import { Injectable, Logger, OnModuleInit, NotFoundException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { calculatePairAddress, calculateAmountOut, calculatePriceImpact } from './utils/uniswap-math';
import { TokenGraph, findBestRouteWithDijkstra } from './utils/route-finder';
import { LiquidityListenerService } from './liquidity-listener.service';

const PAIR_CREATED_EVENT_TOPIC = '0x0d3648bd0f6ba80134a33ba9275ac585d9d315f0ad8355cddefde31afa28d0e9';
const UNISWAP_V2_FACTORY_DEPLOYMENT_BLOCK = '0xa9e47c'; // Block 10,000,000 (approx)

interface PairReserves {
  reserve0: bigint;
  reserve1: bigint;
  token0: string;
  token1: string;
}

/**
 * Service for calculating UniswapV2 swap outputs without on-chain function calls
 *
 * Uses CREATE2 to deterministically calculate pair addresses and fetches reserves
 * via raw JSON-RPC calls. All swap calculations are performed off-chain using the
 * constant product AMM formula with 0.3% fee.
 *
 * @class UniswapService
 */
@Injectable()
export class UniswapService implements OnModuleInit {
  private readonly logger = new Logger(UniswapService.name);
  private tokenGraph: TokenGraph;
  private pairCache = new Map<string, PairReserves>();
  private isGraphInitialized = false;

  constructor(
    private configService: ConfigService,
    private liquidityListener: LiquidityListenerService,
  ) {
    this.tokenGraph = new TokenGraph();
  }

  async onModuleInit() {
    // Initialize the token graph by fetching pair creation events
    this.logger.log('Initializing token graph from factory events...');
    await this.initializeTokenGraph();
    this.logger.log('Token graph initialized successfully');
  }

  private async initializeTokenGraph() {
    const httpUrl = this.configService.get<string>('quicknode.httpUrl');
    const factory = this.configService.get<string>('uniswapV2.factory');

    try {
      // Note: We skip initializing the full graph due to RPC limits
      // The graph will be built on-demand when findBestRoute is called
      this.logger.log('Token graph will be built on-demand for route finding');
      this.isGraphInitialized = true;
      return;

      // The code below would fetch all pairs but hits RPC limits
      /*
      const response = await fetch(httpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getLogs',
          params: [{
            fromBlock: UNISWAP_V2_FACTORY_DEPLOYMENT_BLOCK,
            toBlock: 'latest',
            address: factory,
            topics: [PAIR_CREATED_EVENT_TOPIC],
          }],
        }),
      });

      const data = await response.json();

      if (data.error) {
        this.logger.error('RPC error fetching pair events:', data.error);
        throw new Error(data.error.message);
      }

      const logs = data.result || [];
      this.logger.log(`Found ${logs.length} UniswapV2 pairs`);

      // Parse logs and build graph
      for (const log of logs) {
        // Extract token0, token1, and pair address from event data
        // PairCreated event: (address indexed token0, address indexed token1, address pair, uint)
        const token0 = '0x' + log.topics[1].slice(26); // Remove padding
        const token1 = '0x' + log.topics[2].slice(26);
        const pairAddress = '0x' + log.data.slice(26, 66); // First 32 bytes of data

        this.tokenGraph.addPair(token0, token1, pairAddress);
      }

      this.isGraphInitialized = true;
      */
    } catch (error) {
      this.logger.error('Failed to initialize token graph:', error);
      throw error;
    }
  }

  /**
   * Calculate swap output amount for trading tokens on UniswapV2
   *
   * Performs off-chain calculation using:
   * 1. CREATE2 to compute pair address
   * 2. Raw JSON-RPC to fetch reserves
   * 3. AMM formula: amountOut = (amountIn * 997 * reserveOut) / (reserveIn * 1000 + amountIn * 997)
   *
   * @param fromToken - Input token address (ERC-20)
   * @param toToken - Output token address (ERC-20)
   * @param amountIn - Input amount in wei as string
   * @param findBestRoute - Whether to use Dijkstra algorithm to find optimal multi-hop route
   *
   * @returns Swap calculation result with output amount, path, reserves, and price impact
   *
   * @throws {BadRequestException} If amount is invalid or token graph not initialized
   * @throws {NotFoundException} If pair does not exist or has no liquidity
   *
   * @example
   * const result = await service.getSwapOutput(
   *   '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', // WETH
   *   '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', // USDC
   *   '1000000000000000000' // 1 ETH
   * );
   * // Returns: { amountOut: '4153224228', priceImpact: '0.3296', ... }
   */
  async getSwapOutput(
    fromToken: string,
    toToken: string,
    amountIn: string,
    findBestRoute: boolean = false,
  ) {
    const amountInBigInt = BigInt(amountIn);

    if (amountInBigInt <= 0n) {
      throw new BadRequestException('Amount in must be greater than zero');
    }

    if (!this.isGraphInitialized) {
      throw new BadRequestException('Token graph not initialized yet');
    }

    // If not finding best route, try direct pair only
    if (!findBestRoute) {
      return await this.calculateDirectPair(fromToken, toToken, amountInBigInt);
    }

    // Find best route using Dijkstra (includes direct pair as an option)
    const bestRouteResult = await this.findBestRouteForSwap(fromToken, toToken, amountInBigInt);

    if (bestRouteResult) {
      return bestRouteResult;
    }

    // Fallback to direct pair if route finding failed
    return await this.calculateDirectPair(fromToken, toToken, amountInBigInt);
  }

  private async calculateDirectPair(fromToken: string, toToken: string, amountIn: bigint) {
    const factory = this.configService.get<string>('uniswapV2.factory');
    const initCodeHash = this.configService.get<string>('uniswapV2.initCodeHash');

    // Calculate pair address
    const pairAddress = calculatePairAddress(fromToken, toToken, factory, initCodeHash);

    // Get reserves
    const reserves = await this.getReserves(pairAddress, fromToken, toToken);

    // Determine token order
    const [token0] = fromToken.toLowerCase() < toToken.toLowerCase()
      ? [fromToken, toToken]
      : [toToken, fromToken];

    const [reserveIn, reserveOut] = fromToken.toLowerCase() === token0.toLowerCase()
      ? [reserves.reserve0, reserves.reserve1]
      : [reserves.reserve1, reserves.reserve0];

    // Calculate output
    const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

    // Calculate price impact
    const priceImpact = calculatePriceImpact(amountIn, reserveIn, amountOut, reserveOut);

    return {
      fromToken,
      toToken,
      amountIn: amountIn.toString(),
      amountOut: amountOut.toString(),
      path: [fromToken, toToken],
      pairs: [pairAddress],
      reserves: {
        reserve0: reserves.reserve0.toString(),
        reserve1: reserves.reserve1.toString(),
      },
      priceImpact,
    };
  }

  private async findBestRouteForSwap(fromToken: string, toToken: string, amountIn: bigint) {
    // Most traded tokens on UniswapV2
    const commonBases = [
      '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', // WETH
      '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', // USDC
      '0xdAC17F958D2ee523a2206206994597C13D831ec7', // USDT
      '0x6B175474E89094C44Da98b954EedeAC495271d0F', // DAI
      '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', // WBTC
    ];

    // Build a focused token graph with common bases + input/output tokens
    const relevantTokens = [...new Set([fromToken, toToken, ...commonBases])];
    const focusedGraph = this.liquidityListener.getTokenGraph();
    const pairReservesMap = new Map<string, PairReserves>();

    const factory = this.configService.get<string>('uniswapV2.factory');
    const initCodeHash = this.configService.get<string>('uniswapV2.initCodeHash');

    // Use cached reserves from LiquidityListenerService
    const cachedReserves = this.liquidityListener.getAllReserves();

    // For each pair in cache, convert to PairReserves format
    for (const [pairAddress, pairData] of cachedReserves) {
      pairReservesMap.set(pairAddress, {
        reserve0: pairData.reserve0,
        reserve1: pairData.reserve1,
        token0: pairData.token0,
        token1: pairData.token1,
      });
    }

    // Fetch user token pairs on-demand (without caching) and add to graph
    for (let i = 0; i < relevantTokens.length; i++) {
      for (let j = i + 1; j < relevantTokens.length; j++) {
        const token0 = relevantTokens[i];
        const token1 = relevantTokens[j];

        // Calculate pair address
        const pairAddress = calculatePairAddress(token0, token1, factory, initCodeHash);

        // If not already in the map, fetch it (will use cache for base pairs, fetch for others)
        if (!pairReservesMap.has(pairAddress.toLowerCase())) {
          const pairData = await this.liquidityListener.fetchPairReserves(token0, token1);
          if (pairData && pairData.reserve0 > 0n && pairData.reserve1 > 0n) {
            pairReservesMap.set(pairAddress.toLowerCase(), {
              reserve0: pairData.reserve0,
              reserve1: pairData.reserve1,
              token0: pairData.token0,
              token1: pairData.token1,
            });
            // Add to the graph so Dijkstra can find it
            focusedGraph.addPair(token0, token1, pairAddress);
            this.logger.debug(`Fetched pair ${token0.slice(0, 6)}.../${token1.slice(0, 6)}... with reserves`);
          }
        }
      }
    }

    // Find best route using Dijkstra with the focused graph
    const route = findBestRouteWithDijkstra(
      focusedGraph,
      fromToken,
      toToken,
      amountIn,
      pairReservesMap,
      calculateAmountOut,
      3, // Max 3 hops
    );

    if (!route) {
      return null;
    }

    // Calculate final price impact
    const firstPair = pairReservesMap.get(route.pairs[0].toLowerCase());
    if (firstPair) {
      const [token0] = route.path[0].toLowerCase() < route.path[1].toLowerCase()
        ? [route.path[0], route.path[1]]
        : [route.path[1], route.path[0]];

      const [reserveIn, reserveOut] = route.path[0].toLowerCase() === token0.toLowerCase()
        ? [firstPair.reserve0, firstPair.reserve1]
        : [firstPair.reserve1, firstPair.reserve0];

      route.priceImpact = calculatePriceImpact(amountIn, reserveIn, route.amountOut, reserveOut);
    }

    return {
      fromToken,
      toToken,
      amountIn: amountIn.toString(),
      amountOut: route.amountOut.toString(),
      path: route.path,
      pairs: route.pairs,
      priceImpact: route.priceImpact,
    };
  }

  private async getReserves(pairAddress: string, token0Addr: string, token1Addr: string): Promise<PairReserves> {
    // Check cache first
    const cacheKey = pairAddress.toLowerCase();
    const cached = this.pairCache.get(cacheKey);

    // Use cached if less than 12 seconds old (one block)
    if (cached && Date.now() - (cached as any).timestamp < 12000) {
      return cached;
    }

    const httpUrl = this.configService.get<string>('quicknode.httpUrl');

    try {
      // Call getReserves() on the pair contract
      const response = await fetch(httpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_call',
          params: [
            {
              to: pairAddress,
              data: '0x0902f1ac', // getReserves() function selector
            },
            'latest',
          ],
        }),
      });

      const data = await response.json();

      if (data.error) {
        throw new NotFoundException('Pair does not exist or has no liquidity');
      }

      const result = data.result;

      // Check if result is empty (pair doesn't exist)
      if (!result || result === '0x' || result.length < 130) {
        throw new NotFoundException('Pair does not exist or has no liquidity');
      }

      // Parse reserves from the result
      // getReserves returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)
      const reserve0 = BigInt('0x' + result.slice(2, 66));
      const reserve1 = BigInt('0x' + result.slice(66, 130));

      const reserves: PairReserves = {
        reserve0,
        reserve1,
        token0: token0Addr,
        token1: token1Addr,
      };

      // Cache with timestamp
      (reserves as any).timestamp = Date.now();
      this.pairCache.set(cacheKey, reserves);

      return reserves;
    } catch (error) {
      this.logger.error(`Failed to get reserves for pair ${pairAddress}:`, error);
      throw error;
    }
  }
}

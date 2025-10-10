import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { calculatePairAddress } from './utils/uniswap-math';
import { TokenGraph } from './utils/route-finder';
import * as WS from 'ws';

const SYNC_EVENT_TOPIC = '0x1c411e9a96e071241c2f21f7726b17ae89e3cab4c78be50e062b03a9fffbbad1';

export interface PairReserves {
  reserve0: bigint;
  reserve1: bigint;
  token0: string;
  token1: string;
  pairAddress: string;
  lastUpdate: number;
}

// Common base tokens on UniswapV2
const COMMON_BASES = [
  '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', // WETH
  '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', // USDC
  '0xdAC17F958D2ee523a2206206994597C13D831ec7', // USDT
  '0x6B175474E89094C44Da98b954EedeAC495271d0F', // DAI
  '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', // WBTC
];

@Injectable()
export class LiquidityListenerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LiquidityListenerService.name);
  private reservesCache = new Map<string, PairReserves>();
  private tokenGraph = new TokenGraph();
  private subscribedPairs = new Set<string>();
  private wsProvider: WS.WebSocket;
  private isConnected = false;
  private reconnectAttempts = 0;
  private reconnectTimeout: NodeJS.Timeout;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    this.logger.log('Warming liquidity cache with common base pairs...');
    await this.warmCache();
    this.logger.log(`Cache warmed with ${this.reservesCache.size} pairs`);

    // Connect to WebSocket and subscribe to Sync events
    await this.connectWebSocket();
  }

  async onModuleDestroy() {
    if (this.wsProvider) {
      this.wsProvider.close();
    }
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }
  }

  private async warmCache() {
    const factory = this.configService.get<string>('uniswapV2.factory');
    const initCodeHash = this.configService.get<string>('uniswapV2.initCodeHash');
    const httpUrl = this.configService.get<string>('quicknode.httpUrl');

    // Get all pair combinations between common bases
    const pairs: Array<{ token0: string; token1: string; pairAddress: string }> = [];

    for (let i = 0; i < COMMON_BASES.length; i++) {
      for (let j = i + 1; j < COMMON_BASES.length; j++) {
        const tokenA = COMMON_BASES[i];
        const tokenB = COMMON_BASES[j];
        const pairAddress = calculatePairAddress(tokenA, tokenB, factory, initCodeHash);

        // Sort tokens to match Uniswap's token0/token1 ordering
        const [token0, token1] =
          tokenA.toLowerCase() < tokenB.toLowerCase() ? [tokenA, tokenB] : [tokenB, tokenA];

        pairs.push({ token0, token1, pairAddress });
      }
    }

    this.logger.log(`Fetching reserves for ${pairs.length} pairs...`);

    // Fetch reserves for all pairs in parallel
    const results = await Promise.allSettled(
      pairs.map(async ({ token0, token1, pairAddress }) => {
        try {
          const response = await fetch(httpUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: Date.now(),
              method: 'eth_call',
              params: [
                {
                  to: pairAddress,
                  data: '0x0902f1ac', // getReserves()
                },
                'latest',
              ],
            }),
          });

          const data = await response.json();
          const result = data.result;

          // Skip if pair doesn't exist
          if (!result || result === '0x' || result.length < 130) {
            return null;
          }

          const reserve0 = BigInt('0x' + result.slice(2, 66));
          const reserve1 = BigInt('0x' + result.slice(66, 130));

          // Only cache if pair has liquidity
          if (reserve0 > 0n && reserve1 > 0n) {
            const pairReserves: PairReserves = {
              reserve0,
              reserve1,
              token0,
              token1,
              pairAddress,
              lastUpdate: Date.now(),
            };

            this.reservesCache.set(pairAddress.toLowerCase(), pairReserves);
            this.tokenGraph.addPair(token0, token1, pairAddress);

            return pairReserves;
          }

          return null;
        } catch (error) {
          this.logger.warn(`Failed to fetch reserves for ${pairAddress}: ${error.message}`);
          return null;
        }
      }),
    );

    const successfulPairs = results.filter(
      (r) => r.status === 'fulfilled' && r.value !== null,
    ).length;
    this.logger.log(`Successfully cached ${successfulPairs} pairs with liquidity`);
  }

  private async connectWebSocket() {
    const wssUrl = this.configService.get<string>('quicknode.wssUrl');
    const maxAttempts = this.configService.get<number>('websocket.maxReconnectAttempts');

    if (this.reconnectAttempts >= maxAttempts) {
      this.logger.error(
        `Max reconnection attempts (${maxAttempts}) reached. Stopping reconnection.`,
      );
      return;
    }

    try {
      this.logger.log('Connecting liquidity WebSocket...');
      this.wsProvider = new WS.WebSocket(wssUrl);

      this.wsProvider.on('open', () => {
        this.logger.log('Liquidity WebSocket connected successfully');
        this.isConnected = true;
        this.reconnectAttempts = 0;

        // Subscribe to Sync events for all cached pairs
        this.subscribeToLiquidityUpdates();
      });

      this.wsProvider.on('message', (data: WS.RawData) => {
        try {
          const message = JSON.parse(data.toString());
          this.handleMessage(message);
        } catch (error) {
          this.logger.error('Error parsing WebSocket message:', error);
        }
      });

      this.wsProvider.on('error', (error) => {
        this.logger.error('Liquidity WebSocket error:', error.message);
        this.isConnected = false;
      });

      this.wsProvider.on('close', () => {
        this.logger.warn('Liquidity WebSocket connection closed');
        this.isConnected = false;
        this.reconnect();
      });
    } catch (error) {
      this.logger.error('Error creating liquidity WebSocket connection:', error);
      this.reconnect();
    }
  }

  private reconnect() {
    const delay = this.configService.get<number>('websocket.reconnectDelay');

    this.reconnectAttempts++;
    this.logger.log(
      `Attempting to reconnect liquidity WebSocket in ${delay}ms (attempt ${this.reconnectAttempts})...`,
    );

    this.reconnectTimeout = setTimeout(() => {
      this.connectWebSocket();
    }, delay);
  }

  private handleMessage(message: any) {
    // Handle subscription confirmation
    if (message.result && !message.params) {
      this.logger.log(`Liquidity subscription confirmed: ${message.result}`);
      return;
    }

    // Handle log events
    if (message.method === 'eth_subscription' && message.params) {
      const result = message.params.result;
      if (result.address) {
        this.handleSyncLog(result);
      }
    }
  }

  private subscribeToLiquidityUpdates() {
    const pairAddresses = Array.from(this.reservesCache.keys());

    if (pairAddresses.length === 0) {
      this.logger.warn('No pairs to subscribe to');
      return;
    }

    this.logger.log(`Subscribing to Sync events for ${pairAddresses.length} pairs...`);

    // Subscribe to logs for all cached pairs
    this.wsProvider.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'eth_subscribe',
        params: [
          'logs',
          {
            address: pairAddresses,
            topics: [SYNC_EVENT_TOPIC],
          },
        ],
      }),
    );

    for (const pairAddress of pairAddresses) {
      this.subscribedPairs.add(pairAddress);
    }

    this.logger.log(`Subscribed to Sync events for ${pairAddresses.length} pairs`);
  }

  private subscribeToFairSync(pairAddress: string) {
    if (this.subscribedPairs.has(pairAddress) || !this.isConnected) {
      return;
    }

    // Subscribe to Sync event for a single pair
    this.wsProvider.send(
      JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'eth_subscribe',
        params: [
          'logs',
          {
            address: [pairAddress],
            topics: [SYNC_EVENT_TOPIC],
          },
        ],
      }),
    );

    this.subscribedPairs.add(pairAddress);
    this.logger.debug(`Subscribed to Sync events for pair ${pairAddress}`);
  }

  private handleSyncLog(log: any) {
    // Sync event: Sync(uint112 reserve0, uint112 reserve1)
    // Data contains reserve0 (32 bytes) and reserve1 (32 bytes)
    const pairAddress = log.address;
    const data = log.data;

    if (!data || data.length < 130) {
      return;
    }

    const reserve0 = BigInt('0x' + data.slice(2, 66));
    const reserve1 = BigInt('0x' + data.slice(66, 130));

    this.handleSyncEvent(pairAddress, reserve0, reserve1);
  }

  handleSyncEvent(pairAddress: string, reserve0: bigint, reserve1: bigint) {
    const cached = this.reservesCache.get(pairAddress.toLowerCase());

    if (cached) {
      cached.reserve0 = reserve0;
      cached.reserve1 = reserve1;
      cached.lastUpdate = Date.now();

      this.logger.debug(
        `Updated reserves for ${pairAddress}: ${reserve0.toString()} / ${reserve1.toString()}`,
      );
    }
  }

  getReserves(pairAddress: string): PairReserves | undefined {
    return this.reservesCache.get(pairAddress.toLowerCase());
  }

  getAllReserves(): Map<string, PairReserves> {
    return this.reservesCache;
  }

  getTokenGraph(): TokenGraph {
    return this.tokenGraph;
  }

  async fetchPairReserves(tokenA: string, tokenB: string): Promise<PairReserves | null> {
    const factory = this.configService.get<string>('uniswapV2.factory');
    const initCodeHash = this.configService.get<string>('uniswapV2.initCodeHash');
    const httpUrl = this.configService.get<string>('quicknode.httpUrl');

    const pairAddress = calculatePairAddress(tokenA, tokenB, factory, initCodeHash);

    // Sort tokens to match Uniswap's token0/token1 ordering
    const [token0, token1] =
      tokenA.toLowerCase() < tokenB.toLowerCase() ? [tokenA, tokenB] : [tokenB, tokenA];

    // Check if it's a cached common base pair
    const existing = this.reservesCache.get(pairAddress.toLowerCase());
    if (existing) {
      // Return cached value for common base pairs (they're updated via WebSocket)
      return existing;
    }

    // For non-base pairs, fetch on-demand without caching
    try {
      const response = await fetch(httpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: Date.now(),
          method: 'eth_call',
          params: [
            {
              to: pairAddress,
              data: '0x0902f1ac',
            },
            'latest',
          ],
        }),
      });

      const data = await response.json();
      const result = data.result;

      if (!result || result === '0x' || result.length < 130) {
        return null;
      }

      const reserve0 = BigInt('0x' + result.slice(2, 66));
      const reserve1 = BigInt('0x' + result.slice(66, 130));

      if (reserve0 > 0n && reserve1 > 0n) {
        // Return fresh data without caching (with correctly sorted tokens)
        return {
          reserve0,
          reserve1,
          token0,
          token1,
          pairAddress,
          lastUpdate: Date.now(),
        };
      }

      return null;
    } catch (error) {
      this.logger.warn(`Failed to fetch reserves for pair ${pairAddress}: ${error.message}`);
      return null;
    }
  }
}

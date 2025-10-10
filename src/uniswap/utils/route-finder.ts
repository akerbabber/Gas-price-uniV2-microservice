/**
 * Route finding utilities for UniswapV2 using Dijkstra's algorithm
 * We use Dijkstra to find the path that maximizes output amount
 */

export interface PairInfo {
  pairAddress: string;
  token0: string;
  token1: string;
  reserve0: bigint;
  reserve1: bigint;
}

export interface Route {
  path: string[];
  pairs: string[];
  amountOut: bigint;
  priceImpact: string;
}

/**
 * Build a graph of token pairs from factory events
 */
export class TokenGraph {
  // Adjacency list: token address -> array of connected tokens with pair info
  private adjacencyList: Map<string, Array<{ token: string; pairAddress: string }>> = new Map();

  addPair(token0: string, token1: string, pairAddress: string) {
    token0 = token0.toLowerCase();
    token1 = token1.toLowerCase();

    // Add edge from token0 to token1
    if (!this.adjacencyList.has(token0)) {
      this.adjacencyList.set(token0, []);
    }
    this.adjacencyList.get(token0).push({ token: token1, pairAddress });

    // Add edge from token1 to token0 (undirected graph)
    if (!this.adjacencyList.has(token1)) {
      this.adjacencyList.set(token1, []);
    }
    this.adjacencyList.get(token1).push({ token: token0, pairAddress });
  }

  getNeighbors(token: string): Array<{ token: string; pairAddress: string }> {
    return this.adjacencyList.get(token.toLowerCase()) || [];
  }

  hasToken(token: string): boolean {
    return this.adjacencyList.has(token.toLowerCase());
  }
}

/**
 * Priority queue implementation for Dijkstra's algorithm
 */
class PriorityQueue<T> {
  private items: Array<{ element: T; priority: bigint }> = [];

  enqueue(element: T, priority: bigint) {
    const item = { element, priority };

    // Insert in sorted order (highest priority first - we want max output)
    let added = false;
    for (let i = 0; i < this.items.length; i++) {
      if (priority > this.items[i].priority) {
        this.items.splice(i, 0, item);
        added = true;
        break;
      }
    }

    if (!added) {
      this.items.push(item);
    }
  }

  dequeue(): T | undefined {
    return this.items.shift()?.element;
  }

  isEmpty(): boolean {
    return this.items.length === 0;
  }
}

interface PathState {
  token: string;
  path: string[];
  pairs: string[];
  amountOut: bigint;
}

/**
 * Find best route using Dijkstra's algorithm
 * Maximizes output amount by exploring highest-output paths first
 *
 * @param graph Token graph
 * @param tokenIn Input token
 * @param tokenOut Output token
 * @param amountIn Input amount
 * @param pairReserves Map of pair address to reserves
 * @param calculateAmountOutFn Function to calculate single hop output
 * @param maxHops Maximum number of hops (default 3)
 * @returns Best route or null if no route found
 */
export function findBestRouteWithDijkstra(
  graph: TokenGraph,
  tokenIn: string,
  tokenOut: string,
  amountIn: bigint,
  pairReserves: Map<string, { reserve0: bigint; reserve1: bigint; token0: string; token1: string }>,
  calculateAmountOutFn: (amountIn: bigint, reserveIn: bigint, reserveOut: bigint) => bigint,
  maxHops: number = 3,
): Route | null {
  tokenIn = tokenIn.toLowerCase();
  tokenOut = tokenOut.toLowerCase();

  // Priority queue: higher output amount = higher priority
  const pq = new PriorityQueue<PathState>();

  // Track best output amount to reach each token
  const bestAmountToToken = new Map<string, bigint>();

  // Initialize with starting token
  pq.enqueue(
    {
      token: tokenIn,
      path: [tokenIn],
      pairs: [],
      amountOut: amountIn,
    },
    amountIn,
  );

  bestAmountToToken.set(tokenIn, amountIn);

  while (!pq.isEmpty()) {
    const current = pq.dequeue();

    // Found destination - return immediately (Dijkstra guarantees this is optimal)
    if (current.token === tokenOut) {
      return {
        path: current.path,
        pairs: current.pairs,
        amountOut: current.amountOut,
        priceImpact: '0', // Will be calculated by caller
      };
    }

    // Skip if path is too long
    if (current.path.length > maxHops) {
      continue;
    }

    // Skip if we've already found a better route to this token
    const currentBest = bestAmountToToken.get(current.token);
    if (currentBest && currentBest > current.amountOut) {
      continue;
    }

    // Explore neighbors
    const neighbors = graph.getNeighbors(current.token);

    for (const { token: nextToken, pairAddress } of neighbors) {
      // Avoid cycles
      if (current.path.includes(nextToken)) {
        continue;
      }

      // Get pair reserves
      const pairInfo = pairReserves.get(pairAddress.toLowerCase());
      if (!pairInfo) {
        continue; // Skip if no reserves available
      }

      // Determine which reserve is for current token and which is for next token
      const currentTokenLower = current.token.toLowerCase();
      const token0Lower = pairInfo.token0.toLowerCase();

      const [reserveIn, reserveOut] =
        currentTokenLower === token0Lower
          ? [pairInfo.reserve0, pairInfo.reserve1]
          : [pairInfo.reserve1, pairInfo.reserve0];

      // Calculate output for this hop
      let nextAmountOut: bigint;
      try {
        nextAmountOut = calculateAmountOutFn(current.amountOut, reserveIn, reserveOut);
      } catch (error) {
        continue; // Skip if calculation fails (e.g., insufficient liquidity)
      }

      // Check if this is a better route to nextToken
      const previousBest = bestAmountToToken.get(nextToken);
      if (!previousBest || nextAmountOut > previousBest) {
        bestAmountToToken.set(nextToken, nextAmountOut);

        pq.enqueue(
          {
            token: nextToken,
            path: [...current.path, nextToken],
            pairs: [...current.pairs, pairAddress],
            amountOut: nextAmountOut,
          },
          nextAmountOut,
        );
      }
    }
  }

  // No route found
  return null;
}

/**
 * Calculate output amount for a multi-hop route (fallback method)
 */
export function calculateRouteOutput(
  route: { path: string[]; pairs: string[] },
  amountIn: bigint,
  pairReserves: Map<string, { reserve0: bigint; reserve1: bigint; token0: string; token1: string }>,
  calculateAmountOutFn: (amountIn: bigint, reserveIn: bigint, reserveOut: bigint) => bigint,
): bigint {
  let currentAmount = amountIn;

  for (let i = 0; i < route.pairs.length; i++) {
    const pairAddress = route.pairs[i];
    const tokenIn = route.path[i];

    const pairInfo = pairReserves.get(pairAddress.toLowerCase());
    if (!pairInfo) {
      throw new Error(`No reserves found for pair ${pairAddress}`);
    }

    const tokenInLower = tokenIn.toLowerCase();
    const token0Lower = pairInfo.token0.toLowerCase();

    const [reserveIn, reserveOut] =
      tokenInLower === token0Lower
        ? [pairInfo.reserve0, pairInfo.reserve1]
        : [pairInfo.reserve1, pairInfo.reserve0];

    currentAmount = calculateAmountOutFn(currentAmount, reserveIn, reserveOut);
  }

  return currentAmount;
}

import { keccak256, solidityPacked, getCreate2Address } from 'ethers';

/**
 * Calculate UniswapV2 pair address using CREATE2
 * @param tokenA First token address
 * @param tokenB Second token address
 * @param factory UniswapV2 factory address
 * @param initCodeHash UniswapV2 init code hash
 * @returns The pair contract address
 */
export function calculatePairAddress(
  tokenA: string,
  tokenB: string,
  factory: string,
  initCodeHash: string,
): string {
  // Sort tokens to match Uniswap's token0/token1 ordering
  const [token0, token1] = tokenA.toLowerCase() < tokenB.toLowerCase()
    ? [tokenA, tokenB]
    : [tokenB, tokenA];

  // Calculate salt for CREATE2
  const salt = keccak256(
    solidityPacked(['address', 'address'], [token0, token1])
  );

  // Calculate CREATE2 address
  const pairAddress = getCreate2Address(
    factory,
    salt,
    initCodeHash,
  );

  return pairAddress;
}

/**
 * Calculate output amount for a swap using Uniswap V2 AMM formula
 * Formula: amountOut = (amountIn * 997 * reserveOut) / (reserveIn * 1000 + amountIn * 997)
 * The 0.3% fee is already included (997/1000)
 *
 * @param amountIn Input amount
 * @param reserveIn Input token reserve
 * @param reserveOut Output token reserve
 * @returns Output amount
 */
export function calculateAmountOut(
  amountIn: bigint,
  reserveIn: bigint,
  reserveOut: bigint,
): bigint {
  if (amountIn <= 0n) {
    throw new Error('Amount in must be greater than zero');
  }

  if (reserveIn <= 0n || reserveOut <= 0n) {
    throw new Error('Insufficient liquidity');
  }

  // Apply 0.3% fee (multiply by 997)
  const amountInWithFee = amountIn * 997n;

  // Calculate numerator
  const numerator = amountInWithFee * reserveOut;

  // Calculate denominator
  const denominator = (reserveIn * 1000n) + amountInWithFee;

  // Return output amount
  return numerator / denominator;
}

/**
 * Calculate price impact of a swap
 * @param amountIn Input amount
 * @param reserveIn Input token reserve
 * @param amountOut Output amount
 * @param reserveOut Output token reserve
 * @returns Price impact as a percentage string
 */
export function calculatePriceImpact(
  amountIn: bigint,
  reserveIn: bigint,
  amountOut: bigint,
  reserveOut: bigint,
): string {
  // Calculate spot price before swap
  const spotPriceBefore = (Number(reserveOut) * 1e18) / Number(reserveIn);

  // Calculate effective price (how much output per unit input)
  const effectivePrice = (Number(amountOut) * 1e18) / Number(amountIn);

  // Calculate price impact percentage
  const priceImpact = ((spotPriceBefore - effectivePrice) / spotPriceBefore) * 100;

  return priceImpact.toFixed(4);
}

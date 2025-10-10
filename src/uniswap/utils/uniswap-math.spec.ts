import { calculatePairAddress, calculateAmountOut, calculatePriceImpact } from './uniswap-math';

describe('UniswapMath', () => {
  const FACTORY_ADDRESS = '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f';
  const INIT_CODE_HASH = '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f';

  // Well-known UniswapV2 pairs for validation
  const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const WETH_USDC_PAIR = '0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc';

  describe('calculatePairAddress', () => {
    it('should calculate correct pair address for WETH/USDC', () => {
      const pairAddress = calculatePairAddress(WETH, USDC, FACTORY_ADDRESS, INIT_CODE_HASH);
      expect(pairAddress.toLowerCase()).toBe(WETH_USDC_PAIR.toLowerCase());
    });

    it('should calculate same address regardless of token order', () => {
      const pair1 = calculatePairAddress(WETH, USDC, FACTORY_ADDRESS, INIT_CODE_HASH);
      const pair2 = calculatePairAddress(USDC, WETH, FACTORY_ADDRESS, INIT_CODE_HASH);
      expect(pair1.toLowerCase()).toBe(pair2.toLowerCase());
    });

    it('should return valid Ethereum address format', () => {
      const pairAddress = calculatePairAddress(WETH, USDC, FACTORY_ADDRESS, INIT_CODE_HASH);
      expect(pairAddress).toMatch(/^0x[a-fA-F0-9]{40}$/);
    });

    it('should be deterministic (same inputs = same output)', () => {
      const pair1 = calculatePairAddress(WETH, USDC, FACTORY_ADDRESS, INIT_CODE_HASH);
      const pair2 = calculatePairAddress(WETH, USDC, FACTORY_ADDRESS, INIT_CODE_HASH);
      expect(pair1).toBe(pair2);
    });

    it('should produce different addresses for different token pairs', () => {
      const DAI = '0x6B175474E89094C44Da98b954EedeAC495271d0F';
      const pairWethUsdc = calculatePairAddress(WETH, USDC, FACTORY_ADDRESS, INIT_CODE_HASH);
      const pairWethDai = calculatePairAddress(WETH, DAI, FACTORY_ADDRESS, INIT_CODE_HASH);
      expect(pairWethUsdc.toLowerCase()).not.toBe(pairWethDai.toLowerCase());
    });
  });

  describe('calculateAmountOut', () => {
    it('should calculate correct output for simple swap', () => {
      // Reserve: 10 ETH and 20,000 USDC
      const amountIn = 1000000000000000000n; // 1 ETH
      const reserveIn = 10000000000000000000n; // 10 ETH
      const reserveOut = 20000000000n; // 20,000 USDC (6 decimals)

      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      // With 0.3% fee: 1 * 997 / (10 * 1000 + 1 * 997) ≈ 0.0906
      // 0.0906 * 20000 ≈ 1812 USDC
      expect(amountOut).toBeGreaterThan(1800000000n);
      expect(amountOut).toBeLessThan(1820000000n);
    });

    it('should apply 0.3% fee correctly', () => {
      const amountIn = 1000000000000000000n; // 1 token
      const reserveIn = 1000000000000000000n; // 1 token
      const reserveOut = 1000000000000000000n; // 1 token

      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      // With equal reserves, doubling input should give less than half output due to fee
      // Expected: ~0.498 tokens (0.5 minus 0.3% fee)
      expect(amountOut).toBeLessThan(500000000000000000n); // Less than 0.5
      expect(amountOut).toBeGreaterThan(490000000000000000n); // But close to 0.5
    });

    it('should handle very small amounts', () => {
      const amountIn = 1n; // Smallest possible amount
      const reserveIn = 1000000000000000000n;
      const reserveOut = 1000000000000000000n;

      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      expect(amountOut).toBeGreaterThanOrEqual(0n);
    });

    it('should handle very large amounts', () => {
      const amountIn = 10000000000000000000000n; // 10,000 tokens
      const reserveIn = 100000000000000000000000n; // 100,000 tokens
      const reserveOut = 200000000000000000000000n; // 200,000 tokens

      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      expect(amountOut).toBeGreaterThan(0n);
      expect(amountOut).toBeLessThan(reserveOut); // Can't get more than reserve
    });

    it('should throw error for zero amount', () => {
      const amountIn = 0n;
      const reserveIn = 1000000000000000000n;
      const reserveOut = 1000000000000000000n;

      expect(() => calculateAmountOut(amountIn, reserveIn, reserveOut)).toThrow(
        'Amount in must be greater than zero',
      );
    });

    it('should throw error for negative amount', () => {
      const amountIn = -1n;
      const reserveIn = 1000000000000000000n;
      const reserveOut = 1000000000000000000n;

      expect(() => calculateAmountOut(amountIn, reserveIn, reserveOut)).toThrow(
        'Amount in must be greater than zero',
      );
    });

    it('should throw error for zero reserves', () => {
      const amountIn = 1000000000000000000n;
      const reserveIn = 0n;
      const reserveOut = 1000000000000000000n;

      expect(() => calculateAmountOut(amountIn, reserveIn, reserveOut)).toThrow(
        'Insufficient liquidity',
      );
    });

    it('should follow constant product formula k = x * y', () => {
      const amountIn = 1000000000000000000n; // 1 ETH
      const reserveIn = 10000000000000000000n; // 10 ETH
      const reserveOut = 20000000000000000000n; // 20 ETH

      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      // After swap: (reserveIn + amountIn * 0.997) * (reserveOut - amountOut) ≈ reserveIn * reserveOut
      const amountInWithFee = (amountIn * 997n) / 1000n;
      const newReserveIn = reserveIn + amountInWithFee;
      const newReserveOut = reserveOut - amountOut;
      const kBefore = reserveIn * reserveOut;
      const kAfter = newReserveIn * newReserveOut;

      // k should increase slightly due to fees
      expect(kAfter).toBeGreaterThanOrEqual(kBefore);
    });

    it('should give diminishing returns for large swaps', () => {
      const reserveIn = 10000000000000000000n; // 10 tokens
      const reserveOut = 10000000000000000000n; // 10 tokens

      const smallSwap = calculateAmountOut(1000000000000000000n, reserveIn, reserveOut); // 1 token
      const largeSwap = calculateAmountOut(5000000000000000000n, reserveIn, reserveOut); // 5 tokens

      // 5x input should give < 5x output due to price impact
      expect(largeSwap).toBeLessThan(smallSwap * 5n);
    });

    it('should be consistent with known WETH/USDC calculations', () => {
      // Real-world scenario: 1 ETH swap with realistic reserves
      const amountIn = 1000000000000000000n; // 1 ETH
      const reserveIn = 50000000000000000000000n; // 50,000 ETH
      const reserveOut = 100000000000000n; // 100,000,000 USDC (6 decimals)

      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      // Expected: ~1,994 USDC (price ~2000, minus 0.3% fee)
      expect(amountOut).toBeGreaterThan(1990000000n); // > 1,990 USDC
      expect(amountOut).toBeLessThan(2000000000n); // < 2,000 USDC
    });
  });

  describe('calculatePriceImpact', () => {
    it('should calculate price impact for tiny swaps (dominated by 0.3% fee)', () => {
      const amountIn = 1000000000000000n; // 0.001 tokens (very small)
      const reserveIn = 10000000000000000000n; // 10 tokens
      const reserveOut = 10000000000000000000n; // 10 tokens
      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      const priceImpact = calculatePriceImpact(amountIn, reserveIn, amountOut, reserveOut);

      // Expected calculation:
      // spotPrice = 1.0 (equal reserves)
      // amountOut = (0.001 * 997 * 10) / (10 * 1000 + 0.001 * 997) ≈ 0.0009970
      // effectivePrice = 0.0009970 / 0.001 = 0.997
      // priceImpact = (1.0 - 0.997) / 1.0 = 0.003 = 0.3%
      const impactValue = parseFloat(priceImpact);
      expect(impactValue).toBeCloseTo(0.3, 1); // ~0.3% (fee effect)
    });

    it('should calculate significant price impact for large swaps', () => {
      const amountIn = 5000000000000000000n; // 5 tokens (50% of reserve)
      const reserveIn = 10000000000000000000n; // 10 tokens
      const reserveOut = 10000000000000000000n;
      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      const priceImpact = calculatePriceImpact(amountIn, reserveIn, amountOut, reserveOut);

      const impactValue = parseFloat(priceImpact);
      expect(impactValue).toBeGreaterThan(10); // > 10% impact
      expect(impactValue).toBeLessThan(50); // < 50% impact
    });

    it('should return price impact as percentage string with 4 decimals', () => {
      const amountIn = 1000000000000000000n;
      const reserveIn = 10000000000000000000n;
      const reserveOut = 20000000000000000000n;
      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      const priceImpact = calculatePriceImpact(amountIn, reserveIn, amountOut, reserveOut);

      expect(priceImpact).toMatch(/^\d+\.\d{4}$/);
    });

    it('should show higher impact for same absolute amount in smaller pool', () => {
      const amountIn = 1000000000000000000n; // 1 token

      // Small pool
      const smallReserveIn = 10000000000000000000n; // 10 tokens
      const smallReserveOut = 10000000000000000000n;
      const smallAmountOut = calculateAmountOut(amountIn, smallReserveIn, smallReserveOut);
      const smallImpact = calculatePriceImpact(
        amountIn,
        smallReserveIn,
        smallAmountOut,
        smallReserveOut,
      );

      // Large pool
      const largeReserveIn = 100000000000000000000n; // 100 tokens
      const largeReserveOut = 100000000000000000000n;
      const largeAmountOut = calculateAmountOut(amountIn, largeReserveIn, largeReserveOut);
      const largeImpact = calculatePriceImpact(
        amountIn,
        largeReserveIn,
        largeAmountOut,
        largeReserveOut,
      );

      expect(parseFloat(smallImpact)).toBeGreaterThan(parseFloat(largeImpact));
    });

    it('should calculate realistic price impact for WETH/USDC swap', () => {
      // 1 ETH swap in deep liquidity pool
      const amountIn = 1000000000000000000n; // 1 ETH
      const reserveIn = 50000000000000000000000n; // 50,000 ETH
      const reserveOut = 100000000000000n; // 100,000,000 USDC (6 decimals)
      const amountOut = calculateAmountOut(amountIn, reserveIn, reserveOut);

      const priceImpact = calculatePriceImpact(amountIn, reserveIn, amountOut, reserveOut);

      // Expected calculation:
      // spotPrice = 100,000,000 / 50,000 = 2000 USDC per ETH
      // amountOut = (1 * 997 * 100M) / (50000 * 1000 + 1 * 997) ≈ 1,994.01 USDC
      // effectivePrice = 1994.01 / 1 = 1994.01 USDC per ETH
      // priceImpact = (2000 - 1994.01) / 2000 ≈ 0.2995% ≈ 0.3%
      const impactValue = parseFloat(priceImpact);
      expect(impactValue).toBeCloseTo(0.3, 1); // ~0.3% (mostly fee, negligible slippage)
    });
  });
});

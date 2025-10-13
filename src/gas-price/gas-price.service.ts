import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { GasPriceListenerService } from './gas-price-listener.service';

/**
 * Service responsible for providing current Ethereum gas prices
 * @class GasPriceService
 */
@Injectable()
export class GasPriceService {
  constructor(private readonly listenerService: GasPriceListenerService) {}

  /**
   * Retrieves the current gas price from in-memory cache
   *
   * Cache is automatically updated via WebSocket subscription to new block events.
   * Response time is typically <5ms due to in-memory caching.
   *
   * @returns {Promise<Object>} Gas price information (EIP-1559)
   * @returns {string} return.baseFeePerGas - Base fee in gwei (9 decimal places)
   * @returns {string} return.maxPriorityFeePerGas - Priority fee (tip) in gwei (9 decimal places)
   * @returns {string} return.maxFeePerGas - Maximum fee in gwei (9 decimal places)
   * @returns {string} return.unit - Unit of measurement ('gwei')
   * @returns {number} return.blockNumber - Ethereum block number
   * @returns {string} return.timestamp - ISO 8601 timestamp
   * @returns {number} return.age_ms - Age of cached data in milliseconds
   *
   * @throws {ServiceUnavailableException} When cache is not yet populated
   *
   * @example
   * const gasPrice = await gasPriceService.getGasPrice();
   * // Returns: {
   * //   baseFeePerGas: "25.123456789",
   * //   maxPriorityFeePerGas: "1.500000000",
   * //   maxFeePerGas: "26.623456789",
   * //   unit: "gwei",
   * //   blockNumber: 18500000,
   * //   timestamp: "2025-10-10T15:00:00.000Z",
   * //   age_ms: 145
   * // }
   */
  async getGasPrice() {
    const cached = this.listenerService.getFromCache('gasPrice');

    if (!cached) {
      throw new ServiceUnavailableException('Gas price not available yet. Cache is warming up.');
    }

    return {
      baseFeePerGas: cached.baseFeeGwei.toFixed(9),
      maxPriorityFeePerGas: cached.maxPriorityFeeGwei.toFixed(9),
      maxFeePerGas: cached.maxFeeGwei.toFixed(9),
      unit: 'gwei',
      blockNumber: cached.blockNumber,
      timestamp: new Date(cached.timestamp).toISOString(),
      age_ms: Date.now() - cached.timestamp,
    };
  }
}

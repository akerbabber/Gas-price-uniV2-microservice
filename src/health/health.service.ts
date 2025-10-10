import { Injectable } from '@nestjs/common';
import { GasPriceListenerService } from '../gas-price/gas-price-listener.service';

/**
 * Service for monitoring application health status
 *
 * Checks WebSocket connection status, cache freshness, and uptime
 *
 * @class HealthService
 */
@Injectable()
export class HealthService {
  constructor(private readonly gasPriceListener: GasPriceListenerService) {}

  /**
   * Check current health status of the application
   *
   * @returns Health check information including WebSocket status, cache age, and uptime
   *
   * @example
   * const health = service.check();
   * // Returns: {
   * //   status: 'healthy',
   * //   websocket: 'connected',
   * //   lastCacheUpdate: '2025-10-10T15:00:00.000Z',
   * //   cacheAge_ms: 145,
   * //   uptime: 3600
   * // }
   */
  check() {
    const wsConnected = this.gasPriceListener.isWebSocketConnected();
    const lastUpdate = this.gasPriceListener.getLastUpdateTime();
    const cacheAge = lastUpdate > 0 ? Date.now() - lastUpdate : -1;

    const isHealthy = wsConnected && cacheAge >= 0 && cacheAge < 30000;

    return {
      status: isHealthy ? 'healthy' : 'degraded',
      websocket: wsConnected ? 'connected' : 'disconnected',
      lastCacheUpdate: lastUpdate > 0 ? new Date(lastUpdate).toISOString() : 'never',
      cacheAge_ms: cacheAge,
      uptime: Math.floor(process.uptime()),
    };
  }
}

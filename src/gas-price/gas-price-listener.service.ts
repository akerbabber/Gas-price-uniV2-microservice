import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as WS from 'ws';

interface GasPriceCache {
  baseFeePerGas: string;
  gwei: number;
  timestamp: number;
  blockNumber: number;
}

@Injectable()
export class GasPriceListenerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GasPriceListenerService.name);
  private wsProvider: WS.WebSocket;
  private cache = new Map<string, GasPriceCache>();
  private subscriptionId: string;
  private reconnectAttempts = 0;
  private isConnected = false;
  private reconnectTimeout: NodeJS.Timeout;

  constructor(private configService: ConfigService) {}

  async onModuleInit() {
    // Warm the cache with initial data before connecting to WebSocket
    await this.warmCache();
    await this.connectWebSocket();
  }

  private async warmCache() {
    this.logger.log('Warming cache with initial gas price...');
    try {
      const initialData = await this.fetchGasPriceHttp();
      this.cache.set('gasPrice', initialData);
      this.logger.log(
        `Cache warmed: ${initialData.gwei.toFixed(9)} gwei (block ${initialData.blockNumber})`,
      );
    } catch (error) {
      this.logger.error('Failed to warm cache:', error);
      // Continue anyway - WebSocket will populate cache once connected
    }
  }

  async onModuleDestroy() {
    if (this.wsProvider) {
      this.wsProvider.close();
    }
    if (this.reconnectTimeout) {
      clearTimeout(this.reconnectTimeout);
    }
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
      this.logger.log('Connecting to WebSocket...');
      this.wsProvider = new WS.WebSocket(wssUrl);

      this.wsProvider.on('open', () => {
        this.logger.log('WebSocket connected successfully');
        this.isConnected = true;
        this.reconnectAttempts = 0;

        // Subscribe to new block headers
        this.wsProvider.send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_subscribe',
            params: ['newHeads'],
          }),
        );
        this.logger.log('Subscribed to newHeads');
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
        this.logger.error('WebSocket error:', error.message);
        this.isConnected = false;
      });

      this.wsProvider.on('close', () => {
        this.logger.warn('WebSocket connection closed');
        this.isConnected = false;
        this.reconnect();
      });
    } catch (error) {
      this.logger.error('Error creating WebSocket connection:', error);
      this.reconnect();
    }
  }

  private handleMessage(message: any) {
    // Handle subscription confirmation
    if (message.result && !message.params && message.id === 1) {
      this.subscriptionId = message.result;
      this.logger.log(`Subscription confirmed: ${this.subscriptionId}`);
      return;
    }

    // Handle new block events - extract gas price directly from block header
    if (message.method === 'eth_subscription' && message.params) {
      this.onNewBlock(message.params.result);
    }
  }

  private onNewBlock(blockHeader: any) {
    const blockNumber = parseInt(blockHeader.number, 16);
    const baseFeePerGas = blockHeader.baseFeePerGas;

    if (!baseFeePerGas) {
      this.logger.warn(`Block ${blockNumber} has no baseFeePerGas (pre-EIP-1559)`);
      return;
    }

    // Extract gas price directly from the block header - no additional RPC call needed!
    const baseFeePerGasBigInt = BigInt(baseFeePerGas);
    const gwei = Number(baseFeePerGasBigInt) / 1e9;

    this.cache.set('gasPrice', {
      baseFeePerGas,
      gwei,
      timestamp: Date.now(),
      blockNumber,
    });

    this.logger.debug(
      `Cache updated from block header: ${gwei.toFixed(9)} gwei (block ${blockNumber})`,
    );
  }

  private reconnect() {
    const delay = this.configService.get<number>('websocket.reconnectDelay');

    this.reconnectAttempts++;
    this.logger.log(`Attempting to reconnect in ${delay}ms (attempt ${this.reconnectAttempts})...`);

    this.reconnectTimeout = setTimeout(() => {
      this.connectWebSocket();
    }, delay);
  }

  getFromCache(key: string): GasPriceCache | undefined {
    return this.cache.get(key);
  }

  isWebSocketConnected(): boolean {
    return this.isConnected;
  }

  getLastUpdateTime(): number {
    const cached = this.cache.get('gasPrice');
    return cached ? cached.timestamp : 0;
  }

  async fetchGasPriceHttp(): Promise<GasPriceCache> {
    const httpUrl = this.configService.get<string>('quicknode.httpUrl');

    try {
      // Fetch latest block with baseFeePerGas using raw JSON-RPC
      const response = await fetch(httpUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'eth_getBlockByNumber',
          params: ['latest', false],
        }),
      });

      const data = await response.json();
      const block = data.result;

      const baseFeePerGas = block.baseFeePerGas;
      const blockNumber = parseInt(block.number, 16);
      const baseFeePerGasBigInt = BigInt(baseFeePerGas);
      const gwei = Number(baseFeePerGasBigInt) / 1e9;

      return {
        baseFeePerGas,
        gwei,
        timestamp: Date.now(),
        blockNumber,
      };
    } catch (error) {
      this.logger.error('Error fetching gas price via HTTP:', error);
      throw error;
    }
  }
}

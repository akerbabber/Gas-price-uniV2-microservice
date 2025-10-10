import { Test, TestingModule } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { GasPriceService } from './gas-price.service';
import { GasPriceListenerService } from './gas-price-listener.service';

describe('GasPriceService', () => {
  let service: GasPriceService;
  let listenerService: GasPriceListenerService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GasPriceService,
        {
          provide: GasPriceListenerService,
          useValue: {
            getFromCache: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<GasPriceService>(GasPriceService);
    listenerService = module.get<GasPriceListenerService>(GasPriceListenerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getGasPrice', () => {
    it('should return gas price from cache', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        gwei: 25.123456789,
        timestamp: Date.now() - 1000, // 1 second ago
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result).toBeDefined();
      expect(result.gasPrice).toBe('25.123456789');
      expect(result.unit).toBe('gwei');
      expect(result.blockNumber).toBe(18500000);
      expect(result.timestamp).toBeDefined();
      expect(result.age_ms).toBeGreaterThanOrEqual(1000);
      expect(result.age_ms).toBeLessThan(2000);
    });

    it('should format gas price with exactly 9 decimal places', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        gwei: 1.1,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.gasPrice).toBe('1.100000000');
      expect(result.gasPrice.split('.')[1].length).toBe(9);
    });

    it('should return ISO 8601 formatted timestamp', async () => {
      const testTimestamp = 1696809600000; // 2023-10-09T00:00:00.000Z
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        gwei: 25.123456789,
        timestamp: testTimestamp,
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.timestamp).toBe(new Date(testTimestamp).toISOString());
      expect(result.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });

    it('should calculate age_ms correctly', async () => {
      const ageMs = 5000; // 5 seconds
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        gwei: 25.123456789,
        timestamp: Date.now() - ageMs,
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.age_ms).toBeGreaterThanOrEqual(ageMs);
      expect(result.age_ms).toBeLessThan(ageMs + 100); // Allow 100ms tolerance
    });

    it('should throw ServiceUnavailableException when cache is empty', async () => {
      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(undefined);

      await expect(service.getGasPrice()).rejects.toThrow(ServiceUnavailableException);
      await expect(service.getGasPrice()).rejects.toThrow(
        'Gas price not available yet. Cache is warming up.',
      );
    });

    it('should handle very small gas prices', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x1',
        gwei: 0.000000001,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.gasPrice).toBe('0.000000001');
    });

    it('should handle very large gas prices', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x174876e800',
        gwei: 999999.123456789,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.gasPrice).toBe('999999.123456789');
    });

    it('should include all required fields in response', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        gwei: 25.123456789,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result).toHaveProperty('gasPrice');
      expect(result).toHaveProperty('unit');
      expect(result).toHaveProperty('blockNumber');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('age_ms');
      expect(Object.keys(result).length).toBe(5);
    });

    it('should respond quickly (performance test)', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        gwei: 25.123456789,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const start = Date.now();
      await service.getGasPrice();
      const duration = Date.now() - start;

      // Should be nearly instantaneous (< 10ms)
      expect(duration).toBeLessThan(10);
    });
  });
});

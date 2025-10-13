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
        maxPriorityFeePerGas: '0x59682f00',
        maxFeePerGas: '0xb68a6c00',
        baseFeeGwei: 25.123456789,
        maxPriorityFeeGwei: 1.5,
        maxFeeGwei: 26.623456789,
        timestamp: Date.now() - 1000, // 1 second ago
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result).toBeDefined();
      expect(result.baseFeePerGas).toBe('25.123456789');
      expect(result.maxPriorityFeePerGas).toBe('1.500000000');
      expect(result.maxFeePerGas).toBe('26.623456789');
      expect(result.unit).toBe('gwei');
      expect(result.blockNumber).toBe(18500000);
      expect(result.timestamp).toBeDefined();
      expect(result.age_ms).toBeGreaterThanOrEqual(1000);
      expect(result.age_ms).toBeLessThan(2000);
    });

    it('should format gas price with exactly 9 decimal places', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        maxPriorityFeePerGas: '0x59682f00',
        maxFeePerGas: '0xb68a6c00',
        baseFeeGwei: 1.1,
        maxPriorityFeeGwei: 0.5,
        maxFeeGwei: 1.6,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.baseFeePerGas).toBe('1.100000000');
      expect(result.baseFeePerGas.split('.')[1].length).toBe(9);
    });

    it('should return ISO 8601 formatted timestamp', async () => {
      const testTimestamp = 1696809600000; // 2023-10-09T00:00:00.000Z
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        maxPriorityFeePerGas: '0x59682f00',
        maxFeePerGas: '0xb68a6c00',
        baseFeeGwei: 25.123456789,
        maxPriorityFeeGwei: 1.5,
        maxFeeGwei: 26.623456789,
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
        maxPriorityFeePerGas: '0x59682f00',
        maxFeePerGas: '0xb68a6c00',
        baseFeeGwei: 25.123456789,
        maxPriorityFeeGwei: 1.5,
        maxFeeGwei: 26.623456789,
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
        maxPriorityFeePerGas: '0x1',
        maxFeePerGas: '0x2',
        baseFeeGwei: 0.000000001,
        maxPriorityFeeGwei: 0.000000001,
        maxFeeGwei: 0.000000002,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.baseFeePerGas).toBe('0.000000001');
    });

    it('should handle very large gas prices', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x174876e800',
        maxPriorityFeePerGas: '0x3b9aca00',
        maxFeePerGas: '0x1b8421800',
        baseFeeGwei: 999999.123456789,
        maxPriorityFeeGwei: 1.0,
        maxFeeGwei: 1000000.123456789,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result.baseFeePerGas).toBe('999999.123456789');
    });

    it('should include all required fields in response', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        maxPriorityFeePerGas: '0x59682f00',
        maxFeePerGas: '0xb68a6c00',
        baseFeeGwei: 25.123456789,
        maxPriorityFeeGwei: 1.5,
        maxFeeGwei: 26.623456789,
        timestamp: Date.now(),
        blockNumber: 18500000,
      };

      jest.spyOn(listenerService, 'getFromCache').mockReturnValue(mockCachedData);

      const result = await service.getGasPrice();

      expect(result).toHaveProperty('baseFeePerGas');
      expect(result).toHaveProperty('maxPriorityFeePerGas');
      expect(result).toHaveProperty('maxFeePerGas');
      expect(result).toHaveProperty('unit');
      expect(result).toHaveProperty('blockNumber');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('age_ms');
      expect(Object.keys(result).length).toBe(7);
    });

    it('should respond quickly (performance test)', async () => {
      const mockCachedData = {
        baseFeePerGas: '0x5d21dba00',
        maxPriorityFeePerGas: '0x59682f00',
        maxFeePerGas: '0xb68a6c00',
        baseFeeGwei: 25.123456789,
        maxPriorityFeeGwei: 1.5,
        maxFeeGwei: 26.623456789,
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

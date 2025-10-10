import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { GasPriceService } from './gas-price.service';

@ApiTags('Gas Price')
@Controller()
export class GasPriceController {
  constructor(private readonly gasPriceService: GasPriceService) {}

  @Get('gasPrice')
  @ApiOperation({ summary: 'Get current Ethereum gas price' })
  @ApiResponse({
    status: 200,
    description: 'Returns the current gas price in gwei',
    schema: {
      example: {
        gasPrice: '0.124163095',
        unit: 'gwei',
        blockNumber: 18500000,
        timestamp: '2025-10-09T14:00:00.000Z',
        age_ms: 145,
      },
    },
  })
  @ApiResponse({
    status: 503,
    description: 'Service unavailable - Cache not ready yet',
  })
  async getGasPrice() {
    return this.gasPriceService.getGasPrice();
  }
}

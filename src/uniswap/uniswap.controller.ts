import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiParam, ApiQuery } from '@nestjs/swagger';
import { UniswapService } from './uniswap.service';
import { SwapParamsDto, SwapQueryDto } from './dto/swap-params.dto';

@ApiTags('Uniswap V2')
@Controller()
export class UniswapController {
  constructor(private readonly uniswapService: UniswapService) {}

  @Get('return/:fromTokenAddress/:toTokenAddress/:amountIn')
  @ApiOperation({ summary: 'Calculate UniswapV2 swap output amount' })
  @ApiParam({
    name: 'fromTokenAddress',
    description: 'Input token address',
    example: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  })
  @ApiParam({
    name: 'toTokenAddress',
    description: 'Output token address',
    example: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  })
  @ApiParam({
    name: 'amountIn',
    description: 'Input amount in wei',
    example: '1000000000000000000',
  })
  @ApiQuery({
    name: 'findBestRoute',
    required: false,
    description: 'Find best route using Dijkstra algorithm',
    example: false,
  })
  @ApiResponse({
    status: 200,
    description: 'Returns the swap output amount',
    schema: {
      example: {
        fromToken: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
        toToken: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
        amountIn: '1000000000000000000',
        amountOut: '1850123456',
        path: [
          '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
          '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
        ],
        pairs: ['0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc'],
        reserves: {
          reserve0: '50000000000000000000000',
          reserve1: '92500000000000',
        },
        priceImpact: '0.0054',
      },
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input parameters',
  })
  @ApiResponse({
    status: 404,
    description: 'Pair does not exist',
  })
  async getSwapReturn(@Param() params: SwapParamsDto, @Query() query: SwapQueryDto) {
    return this.uniswapService.getSwapOutput(
      params.fromTokenAddress,
      params.toTokenAddress,
      params.amountIn,
      query.findBestRoute,
    );
  }
}

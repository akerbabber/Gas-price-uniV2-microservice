import { IsEthereumAddress, Matches, IsOptional, IsBoolean } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';

export class SwapParamsDto {
  @ApiProperty({
    description: 'Input token address',
    example: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  })
  @IsEthereumAddress()
  fromTokenAddress: string;

  @ApiProperty({
    description: 'Output token address',
    example: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  })
  @IsEthereumAddress()
  toTokenAddress: string;

  @ApiProperty({
    description: 'Input amount in wei (as string to handle large numbers)',
    example: '1000000000000000000',
  })
  @Matches(/^[0-9]+$/, { message: 'amountIn must be a valid number string' })
  amountIn: string;
}

export class SwapQueryDto {
  @ApiProperty({
    description: 'Whether to find the best route using Dijkstra (may be slower)',
    example: false,
    required: false,
    default: false,
  })
  @IsOptional()
  @IsBoolean()
  @Transform(({ value }) => value === 'true' || value === true)
  findBestRoute?: boolean = false;
}

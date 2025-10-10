import { Module } from '@nestjs/common';
import { UniswapController } from './uniswap.controller';
import { UniswapService } from './uniswap.service';
import { LiquidityListenerService } from './liquidity-listener.service';

@Module({
  controllers: [UniswapController],
  providers: [UniswapService, LiquidityListenerService],
})
export class UniswapModule {}

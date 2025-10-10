import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import blockchainConfig from './config/blockchain.config';
import { GasPriceModule } from './gas-price/gas-price.module';
import { UniswapModule } from './uniswap/uniswap.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [blockchainConfig],
    }),
    GasPriceModule,
    UniswapModule,
    HealthModule,
  ],
})
export class AppModule {}

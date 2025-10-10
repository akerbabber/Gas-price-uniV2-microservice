import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { GasPriceModule } from '../gas-price/gas-price.module';

@Module({
  imports: [GasPriceModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}

import { Module } from '@nestjs/common';
import { GasPriceController } from './gas-price.controller';
import { GasPriceService } from './gas-price.service';
import { GasPriceListenerService } from './gas-price-listener.service';

@Module({
  controllers: [GasPriceController],
  providers: [GasPriceService, GasPriceListenerService],
  exports: [GasPriceListenerService],
})
export class GasPriceModule {}

import { Controller, Get } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Check service health status' })
  @ApiResponse({
    status: 200,
    description: 'Service is healthy',
    schema: {
      example: {
        status: 'healthy',
        websocket: 'connected',
        lastCacheUpdate: '2025-10-09T14:00:00.000Z',
        cacheAge_ms: 145,
        uptime: 3600,
      },
    },
  })
  check() {
    return this.healthService.check();
  }
}

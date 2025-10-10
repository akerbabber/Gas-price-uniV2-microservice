import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Enable CORS
  const enableCors = process.env.ENABLE_CORS === 'true';
  if (enableCors) {
    app.enableCors();
  }

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Global exception filter
  app.useGlobalFilters(new AllExceptionsFilter());

  // Swagger documentation
  const config = new DocumentBuilder()
    .setTitle('Gas Price & UniswapV2 Microservice')
    .setDescription(
      'Microservice for fetching Ethereum gas prices and calculating UniswapV2 swap outputs',
    )
    .setVersion('1.0')
    .addTag('Gas Price', 'Ethereum gas price endpoints')
    .addTag('Uniswap V2', 'UniswapV2 swap calculation endpoints')
    .addTag('Health', 'Service health check endpoints')
    .addServer('https://getamountout-gasprice-zuu7g.ondigitalocean.app/gas-price-univ2-microservice2', 'Production')
    .addServer('http://localhost:3000', 'Local Development')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  const port = process.env.PORT || 3000;
  await app.listen(port, '0.0.0.0');

  console.log(`
    🚀 Application is running on: http://0.0.0.0:${port}
    📚 API Documentation: http://0.0.0.0:${port}/api
    ❤️  Health Check: http://0.0.0.0:${port}/health
  `);
}

bootstrap();

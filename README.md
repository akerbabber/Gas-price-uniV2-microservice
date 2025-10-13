# Gas Price & UniswapV2 Microservice

[![CI](https://github.com/akerbabber/Gas-price-uniV2-microservice/actions/workflows/ci.yml/badge.svg)](https://github.com/akerbabber/Gas-price-uniV2-microservice/actions/workflows/ci.yml)
[![CodeQL](https://github.com/akerbabber/Gas-price-uniV2-microservice/actions/workflows/codeql.yml/badge.svg)](https://github.com/akerbabber/Gas-price-uniV2-microservice/actions/workflows/codeql.yml)

A high-performance NestJS microservice for fetching Ethereum gas prices and calculating UniswapV2 swap outputs.

## Features

- **Real-time EIP-1559 Gas Prices**: WebSocket-based event-driven gas price updates (<5ms response time)
- **Complete Fee Structure**: Returns baseFeePerGas, maxPriorityFeePerGas, and maxFeePerGas
- **UniswapV2 Calculations**: Calculate swap outputs without on-chain calls
- **Smart Routing**: Dijkstra-based route finding for best swap rates (enabled by default)
- **High Performance**: In-memory caching with automatic updates on new blocks
- **Production Ready**: Docker support, health checks, and comprehensive API documentation

## Architecture

### Gas Price Service
- Subscribes to Ethereum `newHeads` events via WebSocket
- Extracts `baseFeePerGas` directly from block headers (instant update)
- Fetches `maxPriorityFeePerGas` asynchronously via RPC (non-blocking)
- Returns complete EIP-1559 fee structure (base fee, priority fee, max fee)
- Caches gas price in-memory, automatically updated every ~12 seconds
- Falls back to HTTP if WebSocket disconnects

### UniswapV2 Service
- Calculates pair addresses using CREATE2
- Fetches reserves via raw JSON-RPC calls (fast, no ethers overhead)
- Implements AMM formula with 0.3% fee
- Optional route discovery using factory events and Dijkstra's algorithm

## API Endpoints

### 1. Get Gas Price (EIP-1559)
```
GET /gasPrice
```

**Response:**
```json
{
  "baseFeePerGas": "25.123456789",
  "maxPriorityFeePerGas": "1.500000000",
  "maxFeePerGas": "26.623456789",
  "unit": "gwei",
  "blockNumber": 18500000,
  "timestamp": "2025-10-09T14:00:00.000Z",
  "age_ms": 145
}
```

**Fields:**
- `baseFeePerGas`: The base fee from the protocol (updated instantly on new blocks)
- `maxPriorityFeePerGas`: Priority fee (tip) to miners (updated asynchronously)
- `maxFeePerGas`: Maximum total fee (base + priority)
- `unit`: Always "gwei"
- `blockNumber`: Ethereum block number
- `timestamp`: ISO 8601 timestamp
- `age_ms`: Age of cached data in milliseconds

### 2. Calculate Swap Output
```
GET /return/:fromTokenAddress/:toTokenAddress/:amountIn?findBestRoute=false
```

**Example:**
```
GET /return/0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2/0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48/1000000000000000000
```

**Response:**
```json
{
  "fromToken": "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  "toToken": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  "amountIn": "1000000000000000000",
  "amountOut": "1850123456",
  "path": ["0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"],
  "pairs": ["0xB4e16d0168e52d35CaCD2c6185b44281Ec28C9Dc"],
  "reserves": {
    "reserve0": "50000000000000000000000",
    "reserve1": "92500000000000"
  },
  "priceImpact": "0.0054"
}
```

**Query Parameters:**
- `findBestRoute` (optional, default: false): Enable Dijkstra-based route finding for best rates

### 3. Health Check
```
GET /health
```

**Response:**
```json
{
  "status": "healthy",
  "websocket": "connected",
  "lastCacheUpdate": "2025-10-09T14:00:00.000Z",
  "cacheAge_ms": 145,
  "uptime": 3600
}
```

## Installation

### Prerequisites
- Node.js 20+
- QuickNode account (or other Ethereum RPC provider)

### Setup

1. **Clone the repository**
```bash
git clone <repository-url>
cd gas-price-uniV2-microservice
```

2. **Install dependencies**
```bash
npm install
```

3. **Configure environment variables**
```bash
cp .env.example .env
```

Edit `.env` and add your QuickNode URLs:
```env
QUICKNODE_WSS_URL=wss://your-endpoint.quiknode.pro/your-key/
QUICKNODE_HTTP_URL=https://your-endpoint.quiknode.pro/your-key/
```

4. **Run the application**

Development mode:
```bash
npm run start:dev
```

Production mode:
```bash
npm run build
npm run start:prod
```

## Docker Deployment

### Using Docker Compose

1. **Configure environment**
```bash
cp .env.example .env
# Edit .env with your QuickNode URLs
```

2. **Build and run**
```bash
docker-compose up -d
```

3. **View logs**
```bash
docker-compose logs -f
```

4. **Stop the service**
```bash
docker-compose down
```

### Using Docker directly

```bash
docker build -t gas-price-api .
docker run -p 3000:3000 \
  -e QUICKNODE_WSS_URL=wss://your-endpoint.quiknode.pro/your-key/ \
  -e QUICKNODE_HTTP_URL=https://your-endpoint.quiknode.pro/your-key/ \
  gas-price-api
```

## API Documentation

Once the application is running, visit:
- **Swagger UI**: http://localhost:3000/api
- **Health Check**: http://localhost:3000/health

## Performance Characteristics

### Gas Price Endpoint
- **Cache hit**: 1-5ms (in-memory read)
- **Cache freshness**: Updated every ~12 seconds on new blocks
- **Update latency**: <1ms (extracted directly from block header)

### UniswapV2 Endpoint
- **Direct pair**: 100-200ms (single RPC call for reserves)
- **Best route**: 500ms-2s (depends on route complexity and number of pairs)

## Architecture Details

### Event-Driven Gas Price Updates (EIP-1559)
```
1. WebSocket connects to QuickNode
2. Subscribe to 'newHeads' events
3. On new block:
   a. Extract baseFeePerGas from block header (instant)
   b. Update cache immediately with latest base fee + last known priority fee
   c. Fetch updated maxPriorityFeePerGas asynchronously (non-blocking)
   d. Update cache with new priority fee when RPC call completes
4. Users get <5ms cached response with complete EIP-1559 fee structure
```

**Optimization Strategy:**
- Base fee changes frequently and is critical → updated instantly from block header
- Priority fee changes slowly → updated asynchronously without blocking cache
- Last known priority fee used until new value arrives (typically <100ms)

### UniswapV2 Route Finding
```
1. Initialize token graph from PairCreated events
2. Build adjacency list of tradeable token pairs
3. Use Dijkstra's algorithm to find optimal route
4. Calculate output for each hop using AMM formula
5. Return path with maximum output amount
```

## Development

### Run tests
```bash
npm run test
```

### Watch mode
```bash
npm run test:watch
```

### Coverage
```bash
npm run test:cov
```

### Lint
```bash
npm run lint
```

## Technology Stack

- **Framework**: NestJS
- **Language**: TypeScript
- **Blockchain**: ethers.js (minimal usage for utilities)
- **WebSocket**: ws
- **Validation**: class-validator, class-transformer
- **Documentation**: Swagger/OpenAPI
- **Testing**: Jest

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `QUICKNODE_WSS_URL` | QuickNode WebSocket URL | Required |
| `QUICKNODE_HTTP_URL` | QuickNode HTTP URL | Required |
| `ETHEREUM_NETWORK` | Ethereum network | mainnet |
| `UNISWAP_V2_FACTORY` | UniswapV2 factory address | 0x5C69bE... |
| `UNISWAP_V2_INIT_CODE_HASH` | UniswapV2 init code hash | 0x96e8ac... |
| `PORT` | Server port | 3000 |
| `NODE_ENV` | Environment | development |
| `ENABLE_CORS` | Enable CORS | true |
| `WS_RECONNECT_DELAY` | WebSocket reconnect delay (ms) | 5000 |
| `WS_MAX_RECONNECT_ATTEMPTS` | Max reconnection attempts | 10 |

## License

MIT

## Support

For issues or questions, please open a GitHub issue.

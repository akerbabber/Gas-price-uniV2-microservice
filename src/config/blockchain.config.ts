export default () => ({
  quicknode: {
    wssUrl: process.env.QUICKNODE_WSS_URL,
    httpUrl: process.env.QUICKNODE_HTTP_URL,
  },
  ethereum: {
    network: process.env.ETHEREUM_NETWORK || 'mainnet',
  },
  uniswapV2: {
    factory: process.env.UNISWAP_V2_FACTORY || '0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f',
    initCodeHash:
      process.env.UNISWAP_V2_INIT_CODE_HASH ||
      '0x96e8ac4277198ff8b6f785478aa9a39f403cb768dd02cbee326c3e7da348845f',
  },
  websocket: {
    reconnectDelay: parseInt(process.env.WS_RECONNECT_DELAY || '5000', 10),
    maxReconnectAttempts: parseInt(process.env.WS_MAX_RECONNECT_ATTEMPTS || '10', 10),
  },
  server: {
    port: parseInt(process.env.PORT || '3000', 10),
    nodeEnv: process.env.NODE_ENV || 'development',
    enableCors: process.env.ENABLE_CORS === 'true',
  },
});

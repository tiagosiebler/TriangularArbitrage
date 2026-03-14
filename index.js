// load logger library
const logger = require('./lib/LoggerCore');

var env = require('node-env-file');
try {
  env(__dirname + '/.keys');
} catch (e) {
  console.warn('No .keys was provided, running with defaults.');
}
env(__dirname + '/conf.ini');

logger.info('\n\n\n----- Bot Starting : -----\n\n\n');

var exchangeAPI = {};

logger.info('--- Loading Exchange API');

// make exchange module dynamic later
if (process.env.activeExchange == 'binance'){
  logger.info('--- \tActive Exchange:' + process.env.activeExchange);
  // activePairs = process.env.binancePairs;

  const api = require('binance');
  const beautifyResponse = false;
  exchangeAPI = new api.BinanceRest({
    timeout: parseInt(process.env.restTimeout), // Optional, defaults to 15000, is the request time out in milliseconds
    recvWindow: parseInt(process.env.restRecvWindow), // Optional, defaults to 5000, increase if you're getting timestamp errors
    disableBeautification: beautifyResponse
  });
  exchangeAPI.WS = new api.BinanceWS(beautifyResponse);
}

// Load trading settings from environment
const paperTrading = process.env.paperTrading === 'true' || process.env.paperTrading === undefined;
const minOrderAmount = parseFloat(process.env.minOrderAmount) || 0.001;
const minProfitThreshold = parseFloat(process.env.minProfitThreshold) || 0.02;

var botOptions = {
    UI: {
      title: 'Top Potential Arbitrage Triplets, via: ' + process.env.binanceColumns
    },
    arbitrage: {
      paths: process.env.binanceColumns.split(','),
      start: process.env.binanceStartingPoint
    },
    storage: {
      logHistory: false
    },
    trading: {
      paperOnly: paperTrading,
      minOrderAmount: minOrderAmount,
      minProfitThreshold: minProfitThreshold,
      // only candidates with over x% gain potential are queued for trading
      minQueuePercentageThreshold: minProfitThreshold,
      // how many times we need to see the same opportunity before deciding to act on it
      minHitsThreshold: 5
    }
  },
  ctrl = {
    options: botOptions,
    storage: {
      trading: {
      // queued triplets
        queue: [],
        // actively trading triplets
        active: []
      },
      candidates: [],
      streams: [],
      pairRanks: []
    },
    logger: logger,
    exchange: exchangeAPI
  };

ctrl.UI       = require('./lib/UI')(ctrl.options),
ctrl.events   = require('./lib/EventsCore')(ctrl);

// Log trading mode
if (paperTrading) {
  logger.info('=== PAPER TRADING MODE ENABLED ===');
  logger.info(`Min Order Amount: ${minOrderAmount} BTC`);
  logger.info(`Min Profit Threshold: ${minProfitThreshold}%`);
} else {
  logger.info('=== LIVE TRADING MODE ENABLED ===');
  logger.info(`Min Order Amount: ${minOrderAmount} BTC`);
  logger.info(`Min Profit Threshold: ${minProfitThreshold}%`);
  logger.info('WARNING: Real money will be traded!');
}

// We're ready to start. Load up the webhook streams and start making it rain.
require('./lib/BotCore')(ctrl);

ctrl.logger.info('----- Bot Startup Finished -----');

var TradingCore = require('./TradingCore');
var DBHelpers = require('./DBHelpers').DBHelpers;
var PairRanker = require('./PairRanker').PairRanker;

module.exports = (ctrl) => {
  this.dbHelpers = new DBHelpers();
  this.pairRanker = new PairRanker();

  // every pingback from the websocket(s)
  ctrl.storage.streamTick = (stream, streamID) => {
    ctrl.storage.streams[streamID] = stream;

    if (streamID == 'allMarketTickers') {
      // Run logic to check for arbitrage opportunities
      ctrl.storage.candidates = ctrl.currencyCore.getDynamicCandidatesFromStream(stream, ctrl.options.arbitrage);

      // Run logic to check for each pairs ranking
      var pairToTrade = this.pairRanker.getPairRanking(ctrl.storage.candidates, ctrl.storage.pairRanks, ctrl, ctrl.logger);
      if (pairToTrade != 'none') {
        // console.log("<----GO TRADE---->");
      }

      // queue potential trades
      if (this.tradingCore)
        this.tradingCore.updateCandidateQueue(stream, ctrl.storage.candidates, ctrl.storage.trading.queue);

      // update UI with latest values per currency
      ctrl.UI.updateArbitageOpportunities(ctrl.storage.candidates);

      if (ctrl.options.storage.logHistory) {
        // Log arbitrage data to DB, if enabled
        this.dbHelpers.saveArbRows(ctrl.storage.candidates, ctrl.storage.db, ctrl.logger);
        this.dbHelpers.saveRawTick(stream.arr, ctrl.storage.db, ctrl.logger);
      }

    }
  };

  // loading the CurrencyCore starts the streams
  ctrl.logger.info('--- Starting Currency Streams');
  ctrl.currencyCore = require('./CurrencyCore')(ctrl);

  this.tradingCore = TradingCore(ctrl.options.trading, ctrl.currencyCore);
  
  // Set up trading event handlers for live trading
  this.tradingCore.on('tradeCalculated', (data) => {
    ctrl.logger.info(`Trade Calculation: ${data.path} - Profit: ${data.profitPercent.toFixed(4)}%`);
  });
  
  this.tradingCore.on('orderExecuted', (data) => {
    ctrl.logger.info(`Order Executed - Step ${data.step}: ${data.order.symbol} - Qty: ${data.order.executedQty}`);
  });
  
  this.tradingCore.on('tradeCompleted', (result) => {
    ctrl.logger.info(`=== TRADE COMPLETED ===`);
    ctrl.logger.info(`Path: ${result.path}`);
    ctrl.logger.info(`Start: ${result.startAmount} -> End: ${result.finalAmount}`);
    ctrl.logger.info(`Profit: ${result.profit.toFixed(8)} (${result.profitPercent.toFixed(4)}%)`);
  });
  
  this.tradingCore.on('tradeFailed', (error) => {
    ctrl.logger.error(`=== TRADE FAILED ===`);
    ctrl.logger.error(error);
  });
  
  this.tradingCore.on('tradeSkipped', (reason) => {
    ctrl.logger.info(`Trade Skipped: ${reason}`);
  });
  
  // Update trading core with exchange API for live trading
  if (ctrl.exchange && !ctrl.options.trading.paperOnly) {
    ctrl.logger.info('--- Live Trading Mode ENABLED ---');
    // Pass exchange API to processQueue calls
    const originalProcessQueue = this.tradingCore.processQueue;
    this.tradingCore.processQueue = function(queue, stream) {
      originalProcessQueue.call(this, queue, stream, ctrl.exchange);
    };
  } else {
    ctrl.logger.info('--- Paper Trading Mode (default) ---');
  }

  // use this for callbacks for ongoing trade workflows
  // this.tradingCore.on('queueUpdated', (queue, timeStarted)=>{  });
  // this.tradingCore.on('newTradeQueued', (candidate, timeStarted)=>{  });
};

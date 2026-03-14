var inherits = require('util').inherits;  
var EventEmitter = require('events').EventEmitter;

module.exports = TradingCore;

function TradingCore(opts, currencyCore) {  
  if (!(this instanceof TradingCore)) return new TradingCore(opts, currencyCore);

  this._started = Date.now();
  this._minQueuePercentageThreshold = (opts.minQueuePercentageThreshold) ? (opts.minQueuePercentageThreshold / 100) + 1 : 0;
  this._minHitsThreshold = (opts.minHitsThreshold) ? opts.minHitsThreshold : 0;
  this._currencyCore = currencyCore;
  this._activeTrades = {};
  this._paperOnly = opts.trading.paperOnly !== undefined ? opts.trading.paperOnly : true;
  this._minOrderAmount = parseFloat(process.env.minOrderAmount) || 0.001; // Default 0.001 BTC
  
  EventEmitter.call(this);
}

inherits(TradingCore, EventEmitter);

/**
 * Execute a real trade on Binance
 * @param {Object} pathInfo - The arbitrage path information
 * @param {string} pathInfo.a_step_from - First pair (e.g., 'BTCUSDT')
 * @param {string} pathInfo.b_step_from - Second pair (e.g., 'ETHUSDT')
 * @param {string} pathInfo.c_step_from - Third pair (e.g., 'ETHBTC')
 * @param {Object} exchangeAPI - Binance API instance
 */
TradingCore.prototype.executeLiveTrade = async function(pathInfo, exchangeAPI) {
  const self = this;
  
  if (this._paperOnly) {
    self.emit('tradeSkipped', 'Paper trading mode is enabled');
    return null;
  }

  try {
    // Calculate the order amounts based on minOrderAmount
    // For example, if minOrderAmount is 0.001 BTC:
    // Step 1: Buy ETH with BTC (using BTC as base)
    const baseAmount = this._minOrderAmount;
    
    // Get current prices
    const priceA = await exchangeAPI.getPrice({ symbol: pathInfo.a_step_from });
    const priceB = await exchangeAPI.getPrice({ symbol: pathInfo.b_step_from });
    const priceC = await exchangeAPI.getPrice({ symbol: pathInfo.c_step_from });
    
    const priceAVal = parseFloat(priceA.price);
    const priceBVal = parseFloat(priceB.price);
    const priceCVal = parseFloat(priceC.price);
    
    // Calculate amounts for each step
    // Step 1: Sell first asset, buy second
    const step1Receive = baseAmount * priceAVal; // USDT received
    const step2Receive = step1Receive / priceBVal; // ETH received
    const step3Receive = step2Receive * priceCVal; // BTC received
    
    const profit = step3Receive - baseAmount;
    const profitPercent = (profit / baseAmount) * 100;
    
    self.emit('tradeCalculated', {
      path: `${pathInfo.a_step_from} -> ${pathInfo.b_step_from} -> ${pathInfo.c_step_from}`,
      startAmount: baseAmount,
      endAmount: step3Receive,
      profit: profit,
      profitPercent: profitPercent
    });
    
    // Execute the trades in sequence
    // Step 1: Trade on first pair
    const order1 = await exchangeAPI.newOrder({
      symbol: pathInfo.a_step_from,
      side: 'SELL',
      type: 'MARKET',
      quantity: baseAmount
    });
    
    self.emit('orderExecuted', { step: 1, order: order1 });
    
    // Get the actual received amount (may differ due to market fluctuations)
    const received1 = parseFloat(order1.executedQty) * priceAVal;
    
    // Step 2: Trade on second pair
    const order2Amount = received1 / priceBVal;
    const order2 = await exchangeAPI.newOrder({
      symbol: pathInfo.b_step_from,
      side: 'SELL',
      type: 'MARKET',
      quantity: order2Amount
    });
    
    self.emit('orderExecuted', { step: 2, order: order2 });
    
    const received2 = parseFloat(order2.executedQty) * priceBVal;
    
    // Step 3: Trade on third pair
    const order3Amount = received2 / priceCVal;
    const order3 = await exchangeAPI.newOrder({
      symbol: pathInfo.c_step_from,
      side: 'SELL',
      type: 'MARKET',
      quantity: order3Amount
    });
    
    self.emit('orderExecuted', { step: 3, order: order3 });
    
    const finalAmount = parseFloat(order3.executedQty) * priceCVal;
    
    const result = {
      success: true,
      path: `${pathInfo.a_step_from} -> ${pathInfo.b_step_from} -> ${pathInfo.c_step_from}`,
      startAmount: baseAmount,
      finalAmount: finalAmount,
      profit: finalAmount - baseAmount,
      profitPercent: ((finalAmount - baseAmount) / baseAmount) * 100,
      orders: [order1, order2, order3]
    };
    
    self.emit('tradeCompleted', result);
    return result;
    
  } catch (error) {
    self.emit('tradeFailed', error);
    return { success: false, error: error.message };
  }
};

/**
 * Calculate potential profit for a given path
 */
TradingCore.prototype.calculateProfit = async function(pathInfo, exchangeAPI, baseAmount) {
  try {
    const priceA = await exchangeAPI.getPrice({ symbol: pathInfo.a_step_from });
    const priceB = await exchangeAPI.getPrice({ symbol: pathInfo.b_step_from });
    const priceC = await exchangeAPI.getPrice({ symbol: pathInfo.c_step_from });
    
    const priceAVal = parseFloat(priceA.price);
    const priceBVal = parseFloat(priceB.price);
    const priceCVal = parseFloat(priceC.price);
    
    const step1Receive = baseAmount * priceAVal;
    const step2Receive = step1Receive / priceBVal;
    const step3Receive = step2Receive * priceCVal;
    
    const profit = step3Receive - baseAmount;
    const profitPercent = (profit / baseAmount) * 100;
    
    return {
      path: `${pathInfo.a_step_from} -> ${pathInfo.b_step_from} -> ${pathInfo.c_step_from}`,
      startAmount: baseAmount,
      endAmount: step3Receive,
      profit: profit,
      profitPercent: profitPercent,
      prices: { a: priceAVal, b: priceBVal, c: priceCVal }
    };
  } catch (error) {
    return null;
  }
};

TradingCore.prototype.initiateTrade = function(pathInfo){
  var self = this;
  
  /*
   - 
  
  */
}
TradingCore.prototype.updateCandidateQueue = function(stream, candidates, queue){
  var self = this;
    
  for (let i=0;i<candidates.length;i++){
    let cand = candidates[i];
    
    if (cand.rate >= this._minQueuePercentageThreshold){
      let key = cand.a_step_from + cand.b_step_from + cand.c_step_from;
      
      // store in queue using trio key. If new, initialise rates and hits. Else increment hits by 1.
      if (!queue[key]){
        cand.rates = [];
        cand.hits = 1;
        queue[key] = cand;
      } else {
        queue[key].hits++;
      }
      queue[key].rates.push(cand.rate);     
       
    } else {
      // results are sorted descending by rate
      // break to loop, why waste CPU if the rest in this call are definitely not past the threshold.
      break;
    }
  }
  
  // place top candidates at beginning of queue
  if (queue){
    queue.sort(function(a, b) { return parseInt(b.hits) - parseInt(a.hits); });

    self.candidateQueue = queue;
    self.emit('queueUpdated', queue);
    self.processQueue(queue, stream, self.time());
  }

  return queue;
};


// act on elements in the queue that 
TradingCore.prototype.processQueue = function(queue, stream, exchangeAPI){
  var self = this;
  let keys = Object.keys(queue);

  for (let i=0;i<keys.length;i++){
    let cand = queue[keys[i]];
    
    if (cand.hits >= this._minHitsThreshold){
      
      let liveRate = self._currencyCore.getArbitageRate(stream, cand.a_step_from, cand.b_step_from, cand.c_step_from);
      if (liveRate && liveRate.rate >= this._minQueuePercentageThreshold){
        self.emit('newTradeQueued', cand, self.time());
        
        // If not in paper-only mode, attempt live trade
        if (!this._paperOnly && exchangeAPI) {
          this.executeLiveTrade(cand, exchangeAPI);
        }
        
        // begin trading logic. Plan:
        /*
        
      
        */
      }
    }
  }
};

TradingCore.prototype.setPaperOnly = function(paperOnly) {
  this._paperOnly = paperOnly;
  this.emit('paperOnlyChanged', paperOnly);
};

TradingCore.prototype.setMinOrderAmount = function(amount) {
  this._minOrderAmount = amount;
  this.emit('minOrderAmountChanged', amount);
};

TradingCore.prototype.time = function() {  
  var self = this;
  return this._started && Date.now() - this._started;
};

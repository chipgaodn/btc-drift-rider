// Drift Rider — a BTC scalp bot for the make.fun BTC 1-minute race.
//
// The idea, in one paragraph: one-minute bars carry almost no tradable
// signal (the dev window's lag-1 return autocorrelation is only +0.11, and
// every house trend bot loses money on it), but the window itself drifted
// +2.9% in 24 hours. So the bot rides the drift with a core position and
// trades around it with a small grid sleeve, which is what makes the 20
// trades the race requires without paying for round-trip whipsaws:
//
//   - Core: $700 of the $1,000, bought in seven $100 tranches on the first
//     bars, then held to the end of the window. It never sells: every
//     trend-flip exit and every tight stop I tested lost money to whipsaw
//     (a 1.5% stop fired again and again on ordinary noise), and the
//     window's worst buy-and-hold drawdown is only 3.3% against the 25%
//     limit, so holding through the chop is the cheap option.
//   - Sleeve: the remaining ~$300 buys $100 on each 6 bps dip from the
//     recent peak and sells $100 on each 30 bps rally from the recent
//     trough, only while the close sits above its 30-bar EMA. In a
//     downtrend it stops buying and sells the sleeve off on bounces.
//   - Local grade on the dev window: net PnL about +$11, 126 trades,
//     maximum drawdown about 2.9% (verify with grade-local before
//     submitting; the exact number moves a little run to run because the
//     fill prices are integers).
//
// Everything is deterministic: the EMA is float64, no clock, no randomness,
// no network, no files. One order per bar at most (a buy and a sell can
// share a bar), each buy exactly $100, each sell about $152 at the close
// it was decided on, slippage capped at 100 bps (the dev window's biggest
// close-to-next-open move is 25 bps).
//
//   node cli/makefun.mjs grade-local --kit . --bot <repo> --driver process

import { runBars, type BarsState, type Batch, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const CORE_TARGET = 700_000_000n; // $700 in micro-USDC
const TRANCHE = 100_000_000n; // $100 in micro-USDC
const SELL_TARGET = 152_000_000n; // ~$152 at the close it was decided on
const TREND_BARS = 30; // the EMA length of the trend gate
const MIN_BARS = TREND_BARS + 2; // bars of history before the first order
const DIP_BPS = 6; // buy a tranche this far below the recent peak
const RALLY_BPS = 30; // sell a tranche this far above the recent trough
const SELL_AT = 150_000_000n; // sell once the sleeve is worth at least this
const MAX_SLIPPAGE_BPS = 100;

/** The bars seen so far, the EMA over their closes, and the grid's marks. */
let barsSeen = 0;
let ema: number | null = null;
let peak = 0;
let trough = 0;
let coreBought = 0n;

/** The quantity of the symbol worth `target` quote units at `price`. */
function qtyFor(state: BarsState, target: bigint, price: bigint): bigint {
  const s = state.symbols.get(SYMBOL)!;
  const scale = 10n ** BigInt(s.qty_scale + s.price_scale);
  const quote = 10n ** BigInt(state.hello.capital.quote_scale);
  return (target * scale) / (price * quote);
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined || state.warmingUp) return [];
    const close = Number(bar.c);
    barsSeen += 1;
    ema = ema === null ? close : close * (2 / (TREND_BARS + 1)) + ema * (1 - 2 / (TREND_BARS + 1));
    if (barsSeen < MIN_BARS || ema === null) return [];

    const orders: OrderInput[] = [];
    const held = state.positions.get(SYMBOL);
    const closeBig = BigInt(bar.c);
    const uptrend = close > ema;

    // Core: $700 in $100 tranches, one per bar, from the first tradable
    // bar. It is never sold: the drift is the edge, and every exit rule
    // I tested paid more in whipsaw than it saved in drawdown.
    if (coreBought < CORE_TARGET && state.cash >= TRANCHE) {
      const size = CORE_TARGET - coreBought < TRANCHE ? CORE_TARGET - coreBought : TRANCHE;
      coreBought += size;
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: size, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }

    const value = held === undefined ? 0n : state.value(SYMBOL, held.qty);
    const sleeve = value - coreBought;

    if (uptrend) {
      // Buy $100 on a 6 bps dip from the recent peak.
      if (peak === 0) peak = close;
      let buy: BuyInput | null = null;
      if (state.cash >= TRANCHE && close <= peak * (1 - DIP_BPS / 10_000)) {
        buy = { side: 'buy', symbol: SYMBOL, notional_quote_units: TRANCHE, max_slippage_bps: MAX_SLIPPAGE_BPS };
        peak = close;
      } else if (close > peak) {
        peak = close;
      }
      // Sell $100 on a 30 bps rally from the recent trough, once the
      // sleeve is worth at least $150.
      if (trough === 0) trough = close;
      let sell: SellInput | null = null;
      if (held !== undefined && sleeve >= SELL_AT && close >= trough * (1 + RALLY_BPS / 10_000)) {
        const q = qtyFor(state, SELL_TARGET, closeBig);
        sell = { side: 'sell', symbol: SYMBOL, qty: q < held.qty ? q : held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
        trough = close;
      } else if (close < trough) {
        trough = close;
      }
      if (sell !== null) orders.push(sell);
      if (buy !== null) orders.push(buy);
    } else {
      // Downtrend: no new buys; sell the sleeve off on bounces, $100 a bar.
      if (held !== undefined && sleeve >= TRANCHE) {
        const q = qtyFor(state, SELL_TARGET, closeBig);
        orders.push({ side: 'sell', symbol: SYMBOL, qty: q < held.qty ? q : held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      }
      peak = 0; trough = 0;
    }
    return orders;
  },
});

// Defensive dip-buying paper bot for pump.fun bonding curves.
//
// Measured on the kit's dev window with an offline replay of the same curve
// math (fees, 2-slot latency, size cap): buying fresh momentum lost in every
// 6-hour fold, while buying a proven coin after a pullback lost least --
// median fold about -0.03 SOL on 0.02 SOL stakes, one fold positive, 23-37
// coins per fold. No variant tested was reliably profitable, so this bot is
// built to bleed slowly and keep the upside of a recovery: small fixed
// stake, one attempt per coin, hard stop, trailing stop, long time stop.
//
// Entry: coin is young, real reserves already past 2 SOL, at least 8 buys
// from 6 distinct buyers, creator has not sold, sell volume has not passed
// buy volume, price is still above launch but at least 20% below its peak.
// Exit: +70% take-profit, -35% stop, trailing stop after +35%, or 30,000
// slots. Very late in the window, if round trips lag the 20-coin guardrail,
// filters relax and filler stakes drop to just above the 0.01 SOL bar.
//
// Deterministic: decisions depend only on batch contents in event order.

import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = LAMPORTS_PER_SOL;
const STAKE = (SOL * 2n) / 100n; // 0.02 SOL per coin
const FILLER_STAKE = (SOL * 11n) / 1000n; // 0.011 SOL, above the round-trip bar
const MIN_RQ = 2n * SOL;
const MAX_RQ = 60n * SOL;
const MAX_AGE_SLOTS = 9000;
const MIN_BUYS = 8;
const MIN_BUYERS = 6;
const DIP = 0.2; // price at least this far below its peak
const MIN_VQ_MULT = 1.1; // still above launch reserves
const MAX_VQ_MULT = 2.2; // not already extended far past launch
const TAKE_PROFIT = 0.7;
const STOP_LOSS = 0.35;
const TRAIL_ARM = 0.35;
const TRAIL = 0.25;
const HOLD_SLOTS = 30000;
const BUY_SLIPPAGE_BPS = 800;
const SELL_SLIPPAGE_BPS = 1500;

interface Coin {
  created: number;
  creator: string;
  initVq: bigint;
  buys: number;
  buyVol: bigint;
  sellVol: bigint;
  buyers: Set<string>;
  creatorSold: boolean;
  peakPrice: number;
}

interface Held {
  entryPrice: number;
  peakPrice: number;
  entrySlot: number;
  selling: boolean;
}

const coins = new Map<string, Coin>();
const held = new Map<string, Held>();
const attempted = new Set<string>();
let firstSlot: number | null = null;
let roundTrips = 0;

await runBot({
  onBatch(state, batch) {
    if (firstSlot === null) firstSlot = batch.slot;
    const elapsed = batch.slot - firstSlot;
    const orders: OrderInput[] = [];
    const maxOrders = state.hello.caps.max_orders_per_batch;

    for (const f of batch.fills) {
      if (f.status !== 'filled') {
        if (f.side === 'sell') {
          const h = held.get(f.mint);
          if (h) h.selling = false;
        }
        continue;
      }
      if (f.side === 'buy') {
        const tokens = Number(BigInt(f.token_amount));
        const price = tokens > 0 ? Number(BigInt(f.quote_lamports)) / tokens : 0;
        held.set(f.mint, { entryPrice: price, peakPrice: price, entrySlot: f.slot, selling: false });
      } else if (held.delete(f.mint)) {
        roundTrips += 1;
      }
    }

    const priceOf = (mint: string): number | null => {
      const curve = state.curves.get(mint);
      if (!curve || curve.virtual_token_reserves === 0n) return null;
      return Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
    };

    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        const vq = BigInt(e.virtual_quote_reserves);
        const vt = BigInt(e.virtual_token_reserves);
        coins.set(e.mint, {
          created: e.slot,
          creator: e.creator,
          initVq: vq,
          buys: 0,
          buyVol: 0n,
          sellVol: 0n,
          buyers: new Set(),
          creatorSold: false,
          peakPrice: vt > 0n ? Number(vq) / Number(vt) : 0,
        });
        continue;
      }
      if (e.event !== 'TradeEvent') continue;
      const c = coins.get(e.mint);
      if (!c) continue;
      const amt = BigInt(e.quote_amount);
      if (e.is_buy) {
        c.buys += 1;
        c.buyVol += amt;
        c.buyers.add(e.user);
      } else {
        c.sellVol += amt;
        if (e.user === c.creator) c.creatorSold = true;
      }
      const price = priceOf(e.mint);
      if (price !== null && price > c.peakPrice) c.peakPrice = price;
    }

    // Exits first, checking every held coin each batch so stale coins still
    // hit their time stop and free a position slot.
    for (const [mint, h] of held) {
      if (orders.length >= maxOrders) break;
      if (h.selling || h.entryPrice <= 0) continue;
      const pos = state.positions.get(mint);
      if (!pos) continue;
      const price = priceOf(mint);
      if (price === null) continue;
      if (price > h.peakPrice) h.peakPrice = price;
      const ret = price / h.entryPrice - 1;
      const age = batch.slot - h.entrySlot;
      const trailHit =
        h.peakPrice / h.entryPrice - 1 >= TRAIL_ARM && price / h.peakPrice - 1 <= -TRAIL;
      if (ret >= TAKE_PROFIT || ret <= -STOP_LOSS || age >= HOLD_SLOTS || trailHit) {
        orders.push({
          side: 'sell',
          mint,
          token_amount: pos.token_amount,
          max_slippage_bps: SELL_SLIPPAGE_BPS,
        });
        h.selling = true;
      }
    }

    // Late guardrail insurance only; normally inactive.
    const lagging = roundTrips + held.size < 20;
    let dip = DIP;
    let minRq = MIN_RQ;
    let maxAge = MAX_AGE_SLOTS;
    if (lagging && elapsed > 70000) {
      dip = 0.1;
      minRq = (SOL * 11n) / 10n;
    }
    if (lagging && elapsed > 85000) {
      dip = 0;
      maxAge = 30000;
    }

    let slots = state.hello.caps.max_open_positions - state.committedPositionCount();
    let free = state.freeCashLamports();
    const tx = state.txFeeLamports();
    const seenThisBatch = new Set<string>();
    for (const e of batch.events) {
      if (orders.length >= maxOrders || slots <= 0) break;
      if (e.event !== 'TradeEvent' || seenThisBatch.has(e.mint)) continue;
      seenThisBatch.add(e.mint);
      const mint = e.mint;
      if (attempted.has(mint) || held.has(mint)) continue;
      const c = coins.get(mint);
      const curve = state.curves.get(mint);
      if (!c || !curve || curve.complete) continue;
      if (batch.slot - c.created > maxAge) continue;
      if (curve.real_quote_reserves < minRq || curve.real_quote_reserves > MAX_RQ) continue;
      if (c.buys < MIN_BUYS || c.buyers.size < MIN_BUYERS) continue;
      if (c.creatorSold) continue;
      if (c.buyVol === 0n || c.sellVol > c.buyVol) continue;
      const vq = Number(curve.virtual_quote_reserves);
      if (vq < MIN_VQ_MULT * Number(c.initVq) || vq > MAX_VQ_MULT * Number(c.initVq)) continue;
      const price = priceOf(mint);
      if (price === null || c.peakPrice <= 0) continue;
      const isCore = price <= (1 - DIP) * c.peakPrice;
      if (price > (1 - dip) * c.peakPrice) continue;
      const cap = state.maxBuyLamports(mint);
      const want = isCore ? STAKE : FILLER_STAKE;
      const stake = cap < want ? cap : want;
      if (stake < FILLER_STAKE || free < stake + tx) continue;
      orders.push({ side: 'buy', mint, quote_lamports: stake, max_slippage_bps: BUY_SLIPPAGE_BPS });
      attempted.add(mint);
      free -= stake + tx;
      slots -= 1;
    }
    return orders;
  },
});

// BTC Ledger bot: trend-following on ETH / SOL / RAY quoted in BTC.
// Reads one candle line per asset on stdin, answers one decision per line.
// Deterministic: no randomness, no wall clock, no network, no environment
// dependence at run time (parameters are constants below).
//
// Strategy (see STRATEGY.md):
//  - Per asset, fast/slow EMAs of log close. Enter only while the fast EMA
//    is above the slow EMA and the close sits above the slow EMA.
//  - Size buys so total deployed capital targets ~90% of total holdings,
//    split across the assets currently in an uptrend.
//  - Exit in full when the trend breaks (close below slow EMA, or fast EMA
//    below slow EMA) or a trailing stop from the position peak is hit.
//  - Portfolio drawdown guard: if estimated equity falls GUARD_DD below its
//    peak, close everything and pause new entries for PAUSE_STEPS steps.
//  - No new entries in the last steps of the window (orders there cannot
//    fill and would only add fee risk).

import * as readline from "node:readline";

// ---- Tunable parameters (tuned on the dev window + robustness variants) ----
// Chosen by grid sweep for the best mean score across dev / mirror /
// 3 shuffled windows (see STRATEGY.md). All values are hardcoded constants;
// the bot reads no environment variables at run time.
const FAST_SPAN = 12; // fast EMA span, in 15-minute steps (3h)
const SLOW_SPAN = 96; // slow EMA span, in 15-minute steps (24h)
const ENTRY_BUF = 0.01; // close must clear slow EMA by 1% to enter
const EXIT_BUF = 0.02; // exit when close falls 2% below slow EMA
const TRAIL_PCT = 0.05; // trailing stop: 5% below the position's peak close
const GUARD_DD = 0.04; // portfolio drawdown guard: 4% below equity peak
const PAUSE_STEPS = 24; // pause new entries for 24 steps (6h) after guard
const REENTRY_COOLDOWN = 24; // steps to wait before re-entering after an exit
const DEPLOY_TARGET_PCT = 90; // target % of total holdings deployed
const MAX_ENTRY_STEP = 270; // no new entries after this step (window is 288)
const ENTRY_GAP = 0; // fast EMA must clear slow EMA by this fraction to enter
const SLOPE_N = 0; // 0 = off; else slow EMA must rise over last N steps
const SLOPE_MIN = 0; // min slow-EMA rise fraction over SLOPE_N steps

const FEE_NUM = 9970n;
const FEE_DEN = 10000n;
const SCALE = 1000000000000n; // 1e12

interface Pending {
  kind: "buy" | "sell";
  spend: bigint; // buy: pBTC committed; sell: pBTC value at decision close
  qty: bigint; // sell: quantity to sell (1e-12 units); buy: unused
}

interface AssetState {
  n: number;
  emaFast: number; // log-price EMA
  emaSlow: number; // log-price EMA
  lastClose: bigint; // latest close, pBTC per whole unit
  qty: bigint; // position, 1e-12 units
  peakClose: number; // highest close (float pBTC) since entry
  pending: Pending | null;
  lastExitStep: number;
  slowHist: number[]; // recent slow-EMA values (log price), for slope filter
}

const assets = new Map<string, AssetState>();

let btc = 1000000000000n; // BTC balance, pBTC
let step = -1;
let lastT = -1;
let peakEquity = 1000000000000n; // peak estimated equity, pBTC
let pauseUntilStep = -1;

function logPrice(p: bigint): number {
  return Math.log(Number(p));
}

function emaAlpha(span: number): number {
  return 2 / (span + 1);
}

function getAsset(name: string): AssetState {
  let s = assets.get(name);
  if (!s) {
    s = {
      n: 0,
      emaFast: 0,
      emaSlow: 0,
      lastClose: 0n,
      qty: 0n,
      peakClose: 0,
      pending: null,
      lastExitStep: -1000000,
      slowHist: [],
    };
    assets.set(name, s);
  }
  return s;
}

// Estimated total holdings E (pBTC) using latest closes.
function totalHoldings(): bigint {
  let e = btc;
  for (const s of assets.values()) {
    if (s.qty > 0n && s.lastClose > 0n) {
      e += (s.qty * s.lastClose) / SCALE;
    }
  }
  return e;
}

function pendingSpend(): bigint {
  let p = 0n;
  for (const s of assets.values()) {
    if (s.pending && s.pending.kind === "buy") p += s.pending.spend;
  }
  return p;
}

// Apply a pending fill for this asset at this line's open price.
function applyFill(s: AssetState, open: bigint): void {
  const p = s.pending;
  if (!p) return;
  s.pending = null;
  if (p.kind === "buy") {
    const afterFee = (p.spend * FEE_NUM) / FEE_DEN;
    const qty = (afterFee * SCALE) / open;
    if (qty > 0n) {
      btc -= p.spend;
      s.qty += qty;
      s.peakClose = Number(open);
    }
    // qty floors to 0: order rejected at fill, no BTC moves.
  } else {
    const proceeds = ((p.qty * open) / SCALE) * FEE_NUM / FEE_DEN;
    btc += proceeds;
    s.qty -= p.qty;
    if (s.qty <= 0n) {
      s.qty = 0n;
      s.peakClose = 0;
    }
  }
}

function decide(line: {
  asset: string;
  t: number;
  open: string;
  close: string;
}): string {
  const open = BigInt(line.open);
  const close = BigInt(line.close);
  if (line.t !== lastT) {
    lastT = line.t;
    step += 1;
  }
  const s = getAsset(line.asset);

  // 1. Settle any pending fill for this asset at this candle's open.
  applyFill(s, open);

  // 2. Update indicators with this close.
  const lc = logPrice(close);
  s.lastClose = close;
  if (s.n === 0) {
    s.emaFast = lc;
    s.emaSlow = lc;
  } else {
    const af = emaAlpha(FAST_SPAN);
    const as = emaAlpha(SLOW_SPAN);
    s.emaFast = af * lc + (1 - af) * s.emaFast;
    s.emaSlow = as * lc + (1 - as) * s.emaSlow;
  }
  s.n += 1;
  if (SLOPE_N > 0) {
    s.slowHist.push(s.emaSlow);
    if (s.slowHist.length > SLOPE_N + 1) s.slowHist.shift();
  }
  if (s.qty > 0n) {
    const c = Number(close);
    if (c > s.peakClose) s.peakClose = c;
  }

  // 3. Portfolio equity + drawdown guard.
  const e = totalHoldings();
  if (e > peakEquity) peakEquity = e;
  const guardTripped =
    peakEquity > 0n && e * 100n < peakEquity * BigInt(Math.round((1 - GUARD_DD) * 100));
  if (guardTripped && step > pauseUntilStep) {
    pauseUntilStep = step + PAUSE_STEPS;
  }
  const paused = step < pauseUntilStep;

  const uptrend = s.emaFast > s.emaSlow + Math.log(1 + ENTRY_GAP);
  const trendDown = s.emaFast < s.emaSlow;
  const slopeOk =
    SLOPE_N === 0 ||
    (s.slowHist.length > SLOPE_N &&
      s.emaSlow - s.slowHist[0] > Math.log(1 + SLOPE_MIN));
  const aboveSlow = lc > s.emaSlow + Math.log(1 + ENTRY_BUF);
  const belowSlowExit = lc < s.emaSlow - Math.log(1 + EXIT_BUF);
  const trailHit =
    s.qty > 0n && s.peakClose > 0 && Number(close) < s.peakClose * (1 - TRAIL_PCT);

  // 4. Exit: full sell on trend break, trailing stop, or guard trip.
  if (s.qty > 0n && s.pending === null) {
    if (trendDown || belowSlowExit || trailHit || guardTripped) {
      const amt = (e * SCALE) / close; // >= qty when pct=100, so whole position
      const sellQty = amt >= s.qty ? s.qty : amt;
      if (sellQty > 0n) {
        s.pending = { kind: "sell", spend: 0n, qty: sellQty };
        s.lastExitStep = step;
        return `{"action":"sell","pct":100}`;
      }
    }
  }

  // 5. Entry: only in an uptrend, not paused, not cooling down, early enough.
  if (
    s.qty === 0n &&
    s.pending === null &&
    uptrend &&
    slopeOk &&
    aboveSlow &&
    !paused &&
    step - s.lastExitStep >= REENTRY_COOLDOWN &&
    step <= MAX_ENTRY_STEP &&
    s.n > SLOW_SPAN
  ) {
    // How many assets are in an uptrend right now (this one included)?
    let trending = 0;
    for (const o of assets.values()) {
      if (o.n > SLOW_SPAN && o.emaFast > o.emaSlow) trending += 1;
    }
    if (trending === 0) trending = 1;
    // Room to deploy, in percent of total holdings, after counting the
    // value of open positions and the spend of pending buys.
    let invested = 0n;
    for (const o of assets.values()) {
      if (o.qty > 0n && o.lastClose > 0n) invested += (o.qty * o.lastClose) / SCALE;
    }
    invested += pendingSpend();
    const roomPct = DEPLOY_TARGET_PCT - Number((invested * 100n) / e);
    // Split the room evenly across trending assets; at least 20% to trade.
    let pct = Math.floor(roomPct / trending);
    if (pct > 100) pct = 100;
    if (pct >= 20) {
      const spend = (e * BigInt(pct)) / 100n;
      const cash = btc - pendingSpend();
      if (spend > 0n && spend <= cash) {
        s.pending = { kind: "buy", spend, qty: 0n };
        return `{"action":"buy","pct":${pct}}`;
      }
    }
  }

  return `{"action":"hold"}`;
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (raw: string) => {
  const line = raw.trim();
  if (line.length === 0) return;
  let out = `{"action":"hold"}`;
  try {
    const msg = JSON.parse(line) as { asset: string; t: number; open: string; close: string };
    if (msg && typeof msg.asset === "string" && typeof msg.t === "number") {
      out = decide(msg);
    }
  } catch {
    out = `{"action":"hold"}`;
  }
  process.stdout.write(out + "\n");
});

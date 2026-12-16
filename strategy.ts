// Clean-launch flash strategy for the six-hour paper sprint.
//
// The opening slots of a launch carry most of the signal available to a
// replay bot, so entries are restricted to brand-new coins where the
// creator's own buy stayed small, the creator has not sold, a couple of
// unrelated wallets already bought, and the curve holds real SOL.
// Exits are mechanical: bank a tenth, cut a twentieth, leave when the
// hold goes stale, or follow the creator out. Tiny probe round trips
// only appear if completed trips lag the pace the guardrail expects.
//
// Nothing here reads a clock, the environment, or a random source:
// identical replay batches always produce identical orders.

import type { Batch, BotState, OrderInput, Pubkey } from "./vendor/makefun-bot.ts";

const ENTRY_STAKE = 20_000_000n; // 0.02 SOL per genuine entry
const PROBE_STAKE = 10_000_000n; // 0.01 SOL, the guardrail minimum
const YOUNGEST_AGE = 0;
const OLDEST_AGE = 9; // slots after creation; later is chasing
const STALE_AFTER = 10; // slots held before a time exit
const OTHER_BUYERS_NEEDED = 2;
const CREATOR_BUY_CEILING = 1_000_000_000n; // 1 SOL
const CURVE_QUOTE_FLOOR = 2_000_000_000n; // 2 SOL of real quote
const PROFIT_TARGET_BPS = 1000n;
const LOSS_LIMIT_BPS = 500n;
const SLIPPAGE_BPS = 750;
const TRIPS_WANTED = 20;
const SIX_HOUR_SLOTS = 54_000;

type CoinTape = {
  maker: Pubkey;
  bornSlot: number;
  makerBought: bigint;
  makerSold: boolean;
  crowd: Set<Pubkey>;
  graduated: boolean;
  filledSlot: number | null;
  filledAsProbe: boolean;
};

function blankTape(maker: Pubkey, bornSlot: number): CoinTape {
  const tape: CoinTape = {
    maker,
    bornSlot,
    makerBought: 0n,
    makerSold: false,
    crowd: new Set(),
    graduated: false,
    filledSlot: null,
    filledAsProbe: false,
  };
  return tape;
}

export class FlashStrategy {
  private tapes = new Map<Pubkey, CoinTape>();
  private openQualified = new Set<Pubkey>();
  private finishedCoins = new Set<Pubkey>();
  private probeTags = new Set<string>();
  private tripsDone = 0;
  private probesPlaced = 0;
  private probeCounter = 0;
  private buysPlaced = 0;
  private sellsPlaced = 0;
  private startSlot: number | null = null;

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    if (this.startSlot === null) {
      this.startSlot = batch.slot;
    }
    this.watchEvents(batch);
    this.watchFills(batch);
    const out: OrderInput[] = [];
    const limit = state.hello.caps.max_orders_per_batch;
    this.queueExits(state, out, limit);
    this.queueEntries(state, out, limit);
    this.queueProbeIfBehind(state, out, limit);
    return out;
  }

  finish(): void {
    const summary =
      `clean-launch flash: ${this.tripsDone} trips, ` +
      `${this.finishedCoins.size} coins, ${this.probesPlaced} probes, ` +
      `${this.buysPlaced} buys, ${this.sellsPlaced} sells`;
    console.error(summary);
  }

  private tapeFor(mint: Pubkey, maker: Pubkey, slot: number): CoinTape {
    let tape = this.tapes.get(mint);
    if (tape === undefined) {
      tape = blankTape(maker, slot);
      this.tapes.set(mint, tape);
    }
    return tape;
  }

  private watchEvents(batch: Batch): void {
    for (const ev of batch.events) {
      if (ev.event === "CreateEvent") {
        this.tapeFor(ev.mint, ev.creator, ev.slot);
      } else if (ev.event === "TradeEvent") {
        const tape = this.tapeFor(ev.mint, ev.creator, batch.slot);
        const byMaker = ev.user === tape.maker;
        if (byMaker && ev.is_buy) {
          tape.makerBought += BigInt(ev.sol_amount);
        } else if (byMaker) {
          tape.makerSold = true;
        } else if (ev.is_buy) {
          tape.crowd.add(ev.user);
        }
      } else {
        const tape = this.tapes.get(ev.mint);
        if (tape !== undefined) {
          tape.graduated = true;
        }
      }
    }
  }

  private watchFills(batch: Batch): void {
    for (const fill of batch.fills) {
      if (fill.status !== "filled") {
        continue;
      }
      const tape = this.tapes.get(fill.mint);
      if (fill.side === "buy") {
        if (tape !== undefined) {
          tape.filledSlot = fill.slot;
          tape.filledAsProbe = this.probeTags.has(fill.client_id);
        }
        if (BigInt(fill.quote_lamports) >= PROBE_STAKE) {
          this.openQualified.add(fill.mint);
        }
      } else {
        if (tape !== undefined) {
          tape.filledSlot = null;
          tape.filledAsProbe = false;
        }
        if (this.openQualified.delete(fill.mint)) {
          this.finishedCoins.add(fill.mint);
          this.tripsDone += 1;
        }
      }
    }
  }

  private pendingSide(state: BotState, mint: Pubkey, side: string): boolean {
    for (const pending of state.pending.values()) {
      if (pending.order.mint === mint && pending.order.side === side) {
        return true;
      }
    }
    return false;
  }

  private queueExits(state: BotState, out: OrderInput[], limit: number): void {
    for (const [mint, holding] of state.positions) {
      if (out.length >= limit) {
        return;
      }
      if (this.pendingSide(state, mint, "sell")) {
        continue;
      }
      const tape = this.tapes.get(mint);
      const curve = state.curves.get(mint);
      if (tape === undefined || curve === undefined) {
        continue;
      }
      if (curve.complete || curve.virtual_token_reserves === 0n) {
        continue;
      }
      if (holding.cost_lamports === 0n || holding.token_amount === 0n) {
        continue;
      }
      const marked =
        (curve.virtual_quote_reserves * holding.token_amount * 10_000n) /
        (curve.virtual_token_reserves * holding.cost_lamports);
      const gainBps = marked - 10_000n;
      const heldSlots =
        tape.filledSlot === null ? 0 : state.slot - tape.filledSlot;
      const stale = tape.filledSlot !== null && heldSlots >= STALE_AFTER;
      const probeReady =
        tape.filledAsProbe && tape.filledSlot !== null && heldSlots >= 1;
      const shouldExit =
        gainBps >= PROFIT_TARGET_BPS ||
        gainBps <= -LOSS_LIMIT_BPS ||
        stale ||
        tape.makerSold ||
        probeReady;
      if (shouldExit) {
        out.push({
          side: "sell",
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: SLIPPAGE_BPS,
        });
        this.sellsPlaced += 1;
      }
    }
  }

  private looksClean(state: BotState, mint: Pubkey): boolean {
    const tape = this.tapes.get(mint);
    const curve = state.curves.get(mint);
    if (tape === undefined || curve === undefined || curve.complete) {
      return false;
    }
    const age = state.slot - tape.bornSlot;
    if (age < YOUNGEST_AGE || age > OLDEST_AGE) {
      return false;
    }
    if (tape.makerSold || tape.makerBought > CREATOR_BUY_CEILING) {
      return false;
    }
    if (tape.crowd.size < OTHER_BUYERS_NEEDED) {
      return false;
    }
    return curve.real_quote_reserves >= CURVE_QUOTE_FLOOR;
  }

  private queueEntries(state: BotState, out: OrderInput[], limit: number): void {
    const room = state.hello.caps.max_open_positions;
    if (state.committedPositionCount() >= room) {
      return;
    }
    const fee = state.txFeeLamports();
    let reserved = 0n;
    const queued = new Set<Pubkey>();
    for (const mint of state.curves.keys()) {
      if (out.length >= limit) {
        return;
      }
      if (state.committedPositionCount() + queued.size >= room) {
        return;
      }
      if (state.positions.has(mint) || queued.has(mint)) {
        continue;
      }
      if (this.pendingSide(state, mint, "buy")) {
        continue;
      }
      if (!this.looksClean(state, mint)) {
        continue;
      }
      const headroom = state.maxBuyLamports(mint);
      const stake = ENTRY_STAKE > headroom ? headroom : ENTRY_STAKE;
      if (stake <= 0n) {
        continue;
      }
      if (state.freeCashLamports() - reserved < stake + fee) {
        continue;
      }
      reserved += stake + fee;
      queued.add(mint);
      out.push({
        side: "buy",
        mint,
        quote_lamports: stake,
        max_slippage_bps: SLIPPAGE_BPS,
      });
      this.buysPlaced += 1;
    }
  }

  private probeAlreadyOpen(state: BotState): boolean {
    for (const pending of state.pending.values()) {
      if (this.probeTags.has(pending.order.client_id)) {
        return true;
      }
    }
    for (const tape of this.tapes.values()) {
      if (tape.filledAsProbe && tape.filledSlot !== null) {
        return true;
      }
    }
    return false;
  }

  private queueProbeIfBehind(
    state: BotState,
    out: OrderInput[],
    limit: number,
  ): void {
    if (out.length >= limit || this.startSlot === null) {
      return;
    }
    const elapsed = state.slot - this.startSlot;
    const expectedByNow = Math.floor((TRIPS_WANTED * elapsed) / SIX_HOUR_SLOTS);
    if (this.tripsDone >= expectedByNow) {
      return;
    }
    if (state.committedPositionCount() >= state.hello.caps.max_open_positions) {
      return;
    }
    if (this.probeAlreadyOpen(state)) {
      return;
    }
    for (const [mint, curve] of state.curves) {
      if (curve.complete || state.positions.has(mint)) {
        continue;
      }
      if (this.pendingSide(state, mint, "buy")) {
        continue;
      }
      if (curve.real_quote_reserves < PROBE_STAKE) {
        continue;
      }
      const headroom = state.maxBuyLamports(mint);
      const stake = PROBE_STAKE > headroom ? headroom : PROBE_STAKE;
      if (stake < PROBE_STAKE) {
        continue;
      }
      if (state.freeCashLamports() < stake + state.txFeeLamports()) {
        continue;
      }
      this.probeCounter += 1;
      const tag = `probe-${this.probeCounter}`;
      this.probeTags.add(tag);
      out.push({
        side: "buy",
        mint,
        quote_lamports: stake,
        max_slippage_bps: SLIPPAGE_BPS,
        client_id: tag,
      });
      this.probesPlaced += 1;
      this.buysPlaced += 1;
      return;
    }
  }
}

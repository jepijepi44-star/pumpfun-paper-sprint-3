// Entrypoint for the paper-trading sprint entry.
//
// The replay shim in vendor/ speaks the grader's wire protocol; this
// file only hands it a strategy instance and forwards every batch.

import { runBot } from "./vendor/makefun-bot.ts";
import { FlashStrategy } from "./strategy.ts";

const bot = new FlashStrategy();

await runBot({
  onBatch: (state, batch) => bot.onBatch(state, batch),
  onDone: () => bot.finish(),
});

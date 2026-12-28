import { transaction, setting } from "../infrastructure/database.js";
import { feed } from "../trading/brokers.js";
import { match } from "../trading/engine.js";
import { updateMarket } from "./simulation.js";

export function startMarketClock(notify: (owner: string) => void) {
  let running = false;
  const pulse = async () => {
    if (running) return;
    running = true;
    try {
      const batch = await transaction(async (t) => {
        const now = Date.now();
        if (now - Number(await setting(t, "engine", "0")) < 800) return null;
        const rows = await updateMarket(t, now);
        const owners = await match(t);
        return { rows, owners };
      });
      if (batch) {
        feed.emit("market", batch.rows);
        for (const u of batch.owners) notify(u);
      }
    } catch (e) {
      console.error(
        JSON.stringify({
          event: "simulation.failed",
          type: (e as Error).name,
          code: (e as { code?: string }).code,
        }),
      );
    } finally {
      running = false;
    }
  };
  const timer = setInterval(pulse, Number(process.env.TICK_MS || 3500));
  return {
    pulse,
    stop: () => clearInterval(timer),
    async drain() {
      while (running) await new Promise((resolve) => setTimeout(resolve, 30));
    },
  };
}

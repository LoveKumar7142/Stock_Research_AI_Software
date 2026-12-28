import { createServer } from "node:http";
import { initDb, closeDb } from "./infrastructure/database.js";
import { initCache, closeCache } from "./infrastructure/cache.js";
import { host, port } from "./infrastructure/environment.js";
import { selectBroker } from "./trading/brokers.js";
import { seedMarket } from "./market/simulation.js";
import { registerMarketStream } from "./market/stream.js";
import { startMarketClock } from "./market/clock.js";
import { createHttpApp, registerHttpRoutes } from "./routes/web.js";

async function main() {
  const broker = selectBroker();
  await initDb();
  await initCache();
  await seedMarket();
  const app = createHttpApp();
  const server = createServer(app);
  const { io, notify } = registerMarketStream(server, broker);
  registerHttpRoutes(app, broker, notify);
  const clock = startMarketClock(notify);
  await clock.pulse();
  server.listen(port, host, () =>
    console.log(
      JSON.stringify({
        event: "terminal.ready",
        port,
        host,
        mode: "paper",
        storage: process.env.MYSQL_URL ? "mysql" : "sqlite",
      }),
    ),
  );
  async function stop() {
    clock.stop();
    io.close();
    server.close();
    await clock.drain();
    await closeCache();
    await closeDb();
    process.exit(0);
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
main().catch((e) => {
  console.error(
    JSON.stringify({
      event: "startup.failed",
      type: e.name,
      code: e.code,
      message: e.code ? undefined : e.message,
    }),
  );
  process.exitCode = 1;
});

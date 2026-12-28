import { createApp } from "../src/app.js";

if (process.env.DESK_REPORT_WORKER !== "external") {
  console.error(
    "Set DESK_REPORT_WORKER=external on both the web and worker processes.",
  );
  process.exit(1);
}
const context = await createApp({
  background: false,
  enableReplay: false,
  recoverIndexing: false,
});
const run = () => context.platform.jobs.monitor();
const timer = setInterval(run, 10000);
let stopping = false;
void run();
console.log(JSON.stringify({ event: "report_worker.ready" }));

async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  await context.close();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);

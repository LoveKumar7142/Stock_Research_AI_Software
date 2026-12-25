import "./src/config.js";
import { createServer } from "node:http";
import { createConnection } from "node:net";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { PROJECT } from "./src/config.js";
import { createApp } from "./src/app.js";

const args = process.argv.slice(2);
let port = Number(process.env.PORT || 8000),
  terminalEnabled = true;
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--port") port = Number(args[++i]);
  else if (args[i] === "--no-terminal") terminalEnabled = false;
  else {
    console.error("Usage: npm start -- --port 8000 --no-terminal");
    process.exit(1);
  }
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be an integer between 1 and 65535.");
  process.exit(1);
}
function listening(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    const done = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(500, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}
let context,
  server,
  terminal,
  stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  terminal?.kill();
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await context?.close();
}
try {
  if (await listening(port)) {
    console.error(
      `Port ${port} is already in use. Stop the old server with Ctrl+C, or run npm start -- --port ${port + 1}.`,
    );
    process.exitCode = 1;
  } else {
    context = await createApp();
    server = createServer(context.app);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
    console.log(`Stock Intelligence (Node.js) · http://127.0.0.1:${port}`);
    console.log(`API docs · http://127.0.0.1:${port}/docs`);
    console.log(
      `AI · ${context.ai.status().model} · ${context.ai.status().configured ? "configured" : "add OPENAI_API_KEY to backend/.env"}`,
    );
    const terminalRoot = path.join(PROJECT, "trading-terminal"),
      entry = path.join(terminalRoot, "backend", "dist", "server.js");
    if (
      terminalEnabled &&
      port === 8000 &&
      existsSync(entry) &&
      !(await listening(8100))
    ) {
      terminal = spawn(process.execPath, [entry], {
        cwd: terminalRoot,
        windowsHide: true,
        stdio: "inherit",
      });
      terminal.once("error", () =>
        console.error(
          "Paper terminal could not start. Research workspace remains available.",
        ),
      );
    }
    process.once("SIGINT", () =>
      stop().catch(() => {
        process.exitCode = 1;
      }),
    );
    process.once("SIGTERM", () =>
      stop().catch(() => {
        process.exitCode = 1;
      }),
    );
  }
} catch {
  console.error(
    "Server could not start. Check Node 22.13+, backend/.env, the database path and port.",
  );
  await stop();
  process.exitCode = 1;
}

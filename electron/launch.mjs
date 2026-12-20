// Smart launcher for VibeVox Studio (Electron).
// 1. Clears ELECTRON_RUN_AS_NODE (set inside some IDE terminals like Antigravity)
// 2. Checks whether localhost:8080 is already listening; if not, spawns `npm run dev`
// 3. Waits for the server to become reachable, then launches Electron
// 4. Stops the dev server it spawned when the Electron window closes.

import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const targetUrl = process.env.VIBEVOX_URL || "http://localhost:8080";
const port = Number(new URL(targetUrl).port || 80);
const host = "127.0.0.1";

function isPortOpen(p, h) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port: p, host: h });
    socket.setTimeout(350);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    const done = () => {
      socket.destroy();
      resolve(false);
    };
    socket.once("timeout", done);
    socket.once("error", done);
  });
}

async function waitForPort(p, h, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortOpen(p, h)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function main() {
  const isLocalTarget = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(targetUrl);
  let devProc = null;

  if (isLocalTarget && !(await isPortOpen(port, host))) {
    console.log(`[VibeVox Desktop] Starting dev server on ${targetUrl}…`);
    devProc = process.platform === "win32"
      ? spawn("cmd.exe /c npm run dev", {
          cwd: rootDir,
          stdio: "inherit",
          shell: true,
        })
      : spawn("npm", ["run", "dev"], {
          cwd: rootDir,
          stdio: "inherit",
        });

    const ready = await waitForPort(port, host);
    if (!ready) {
      console.error(`[VibeVox Desktop] Dev server did not respond on port ${port} in time.`);
      if (devProc) devProc.kill();
      process.exit(1);
    }
  } else {
    console.log(`[VibeVox Desktop] Using running server at ${targetUrl}`);
  }

  const electronEnv = { ...process.env };
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  const electronExe = process.platform === "win32"
    ? path.join(rootDir, "node_modules", "electron", "dist", "electron.exe")
    : path.join(rootDir, "node_modules", ".bin", "electron");

  const appProc = spawn(electronExe, [path.join(__dirname, "main.cjs")], {
    cwd: rootDir,
    stdio: "inherit",
    env: electronEnv,
  });

  const cleanup = () => {
    if (devProc && !devProc.killed) {
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(devProc.pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        devProc.kill();
      }
    }
  };

  appProc.on("exit", (code) => {
    cleanup();
    process.exit(code ?? 0);
  });

  process.on("SIGINT", () => {
    cleanup();
    process.exit(0);
  });
}

main().catch((err) => {
  console.error("[VibeVox Desktop] Launch failed:", err);
  process.exit(1);
});

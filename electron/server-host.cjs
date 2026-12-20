// Embedded production server host for packaged VibeVox Desktop builds.
// Runs the Nitro node-server output (.output/server/index.mjs) inside Electron's
// own Node runtime (ELECTRON_RUN_AS_NODE=1) bound strictly to 127.0.0.1 on an
// ephemeral port so users never need Node.js installed separately.

const net = require("node:net");
const path = require("node:path");
const fs = require("node:fs");
const { spawn } = require("node:child_process");

function findFreePort(host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function isPortListening(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const sock = net.createConnection({ port, host });
    sock.setTimeout(300);
    sock.once("connect", () => {
      sock.destroy();
      resolve(true);
    });
    const done = () => {
      sock.destroy();
      resolve(false);
    };
    sock.once("timeout", done);
    sock.once("error", done);
  });
}

async function waitForServer(port, host = "127.0.0.1", timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isPortListening(port, host)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
}

/**
 * Resolve the bundled `.output/server/index.mjs` directory when packaged.
 * @returns {{ serverEntry: string, cwd: string } | null}
 */
function resolvePackagedServer() {
  const candidates = [
    path.join(process.resourcesPath || "", "web-output"),
    path.resolve(__dirname, "..", ".output"),
  ];
  for (const base of candidates) {
    const entry = path.join(base, "server", "index.mjs");
    if (fs.existsSync(entry)) {
      return { serverEntry: entry, cwd: base };
    }
  }
  return null;
}

/**
 * Start the embedded loopback server and return { url, stop }.
 */
async function startEmbeddedServer() {
  const resolved = resolvePackagedServer();
  if (!resolved) {
    throw new Error("Packaged VibeVox web server (.output/server/index.mjs) not found.");
  }

  const host = "127.0.0.1";
  const port = await findFreePort(host);
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    HOST: host,
    PORT: String(port),
    NITRO_HOST: host,
    NITRO_PORT: String(port),
  };

  const child = spawn(process.execPath, [resolved.serverEntry], {
    cwd: resolved.cwd,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let stderrBuf = "";
  child.stderr?.on("data", (chunk) => {
    stderrBuf = (stderrBuf + String(chunk)).slice(-2000);
  });

  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (!child.killed && child.exitCode === null) {
      try {
        if (process.platform === "win32") {
          spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
          });
        } else {
          child.kill("SIGTERM");
        }
      } catch {
        // Ignore cleanup errors on shutdown.
      }
    }
  };

  const exitedEarly = new Promise((_resolve, reject) => {
    child.once("exit", (code) => {
      if (!stopped && code !== 0) {
        reject(new Error(`Embedded server exited early (code ${code}): ${stderrBuf.trim()}`));
      }
    });
    child.once("error", reject);
  });

  const ready = await Promise.race([waitForServer(port, host, 20000), exitedEarly]);
  if (!ready) {
    stop();
    throw new Error(`Embedded server timed out on ${host}:${port}. ${stderrBuf.trim()}`);
  }

  return {
    url: `http://${host}:${port}`,
    port,
    stop,
  };
}

module.exports = { startEmbeddedServer, resolvePackagedServer };

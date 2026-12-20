// Cross-platform build helper that compiles VibeVox with Nitro's node-server
// preset so Electron can bundle and run it offline inside the desktop installer.

import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const env = {
  ...process.env,
  VIBEVOX_DESKTOP_BUILD: "1",
};

const viteBin = path.join(rootDir, "node_modules", "vite", "bin", "vite.js");
const child = spawn(process.execPath, [viteBin, "build"], {
  cwd: rootDir,
  env,
  stdio: "inherit",
});

child.on("exit", (code) => process.exit(code ?? 0));
child.on("error", (err) => {
  console.error("[build-desktop-web] Failed:", err);
  process.exit(1);
});

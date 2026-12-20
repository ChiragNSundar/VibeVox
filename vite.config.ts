// The TanStack Start Vite preset configures the following:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro,
//     VITE_* env injection, @ path alias, React/TanStack dedupe,
//     and server entry configuration.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const isDesktopBuild = process.env.VIBEVOX_DESKTOP_BUILD === "1";

export default defineConfig({
  // Desktop installer builds target Node.js so Electron can run the server offline on 127.0.0.1.
  // Regular web builds keep the preset's default Cloudflare target.
  nitro: isDesktopBuild ? { preset: "node-server" } : undefined,
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  vite: {
    server: {
      watch: {
        ignored: ["**/release/**", "**/electron/**"],
      },
    },
    optimizeDeps: {
      include: [
        "use-sync-external-store/shim",
        "use-sync-external-store/shim/with-selector",
      ],
    },
  },
});

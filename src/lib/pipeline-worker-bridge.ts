// Main-thread bridge for pipeline.worker.ts.
// Executes local pipeline via Web Worker with automatic fallback to direct call.
// If the worker errors or hangs, it is terminated and all subsequent calls run
// on the main thread — the user's generation never silently fails.

import type { LocalBrief, LocalPipelineResult, ProgressEvent } from "./local-pipeline";
import type { LlmConfig } from "./llm-config";
import { runLocalPipeline } from "./local-pipeline";

let workerInstance: Worker | null = null;
let workerBroken = false;
let requestIdCounter = 0;

/** Max time (ms) to wait for a worker response before declaring it stuck. */
const WORKER_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes — generous for large models

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  if (!workerInstance) {
    try {
      workerInstance = new Worker(new URL("./pipeline.worker.ts", import.meta.url), { type: "module" });
      // If the worker throws an unrecoverable error, flag it as broken and
      // fall back to main-thread execution for the rest of the session.
      workerInstance.onerror = () => {
        console.warn("[pipeline-worker-bridge] Worker error — falling back to main thread");
        killWorker();
        workerBroken = true;
      };
    } catch {
      workerInstance = null;
      workerBroken = true;
    }
  }
  return workerInstance;
}

function killWorker(): void {
  if (workerInstance) {
    try { workerInstance.terminate(); } catch { /* ignore */ }
    workerInstance = null;
  }
}

export async function runPipelineWorker(
  config: LlmConfig,
  transcript: string,
  brief?: LocalBrief,
  onProgress?: (e: ProgressEvent) => void,
): Promise<LocalPipelineResult> {
  const worker = getWorker();
  if (!worker) {
    // Fallback to main thread execution if Workers are unavailable or broken
    return runLocalPipeline(config, transcript, brief, onProgress);
  }

  const id = ++requestIdCounter;

  return new Promise<LocalPipelineResult>((resolve, reject) => {
    let settled = false;
    let lastProgressAt = Date.now();

    const cleanup = () => {
      settled = true;
      worker.removeEventListener("message", handleMessage);
      clearInterval(heartbeatCheck);
    };

    const fallbackToMainThread = (reason: string) => {
      if (settled) return;
      cleanup();
      console.warn(`[pipeline-worker-bridge] ${reason} — retrying on main thread`);
      killWorker();
      // Don't set workerBroken here: next request will try the worker again.
      // Only permanent worker.onerror sets workerBroken.
      runLocalPipeline(config, transcript, brief, onProgress).then(resolve, reject);
    };

    const handleMessage = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      lastProgressAt = Date.now();

      if (e.data.type === "progress") {
        onProgress?.(e.data.progress);
      } else if (e.data.type === "done") {
        cleanup();
        resolve(e.data.result);
      } else if (e.data.type === "error") {
        cleanup();
        // Worker reported an error — fall back to main thread
        fallbackToMainThread(`Worker error: ${e.data.error}`);
      }
    };

    // Heartbeat: if no message for WORKER_TIMEOUT_MS, the worker may be stuck
    const heartbeatCheck = setInterval(() => {
      if (settled) { clearInterval(heartbeatCheck); return; }
      if (Date.now() - lastProgressAt > WORKER_TIMEOUT_MS) {
        fallbackToMainThread("Worker timed out (no progress)");
      }
    }, 30_000);

    worker.addEventListener("message", handleMessage);
    worker.postMessage({ id, config, transcript, brief });
  });
}

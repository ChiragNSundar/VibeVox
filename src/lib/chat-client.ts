// Central chat client for OpenAI-compatible LLMs.
// Automatically routes through local proxy relay when direct browser fetch
// fails (e.g. CORS block from Unsloth Studio, vLLM, or local servers).
// Safely strips reasoning monologue and <think> tokens from reasoning models.

import { loadLlmConfig, chatTarget, type LlmConfig } from "./llm-config";
import { resolveTarget, applyBodyCompat, type TargetInput } from "./providers";

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ChatClientOptions = {
  config?: LlmConfig;
  target?: TargetInput;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  repeat_penalty?: number;
  signal?: AbortSignal;
};

export type StreamChatOptions = ChatClientOptions & {
  onToken: (chunk: string, accumulated: string) => void;
};

export function cleanModelOutput(raw: string): string {
  if (!raw) return "";
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Strip unclosed <think> tags if model cut off before closing
  cleaned = cleaned.replace(/<think>[\s\S]*$/gi, "").trim();
  // Strip reasoning monologues that start with "We need", "Thinking Process:", etc.
  cleaned = cleaned.replace(/^(?:(?:We|I) need (?:to )?answer user's request|Thinking Process:|Reasoning:|\*\*Reasoning:\*\*)[\s\S]*?(?:\n\n+|\n(?=[A-Z0-9"']))/i, "").trim();
  return cleaned;
}

function buildChatBody(opts: ChatClientOptions, model: string, stream = false): Record<string, unknown> {
  const rawBody: Record<string, unknown> = {
    model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.7,
    max_tokens: opts.max_tokens ?? 2048,
  };
  if (stream) rawBody.stream = true;
  if (opts.top_p !== undefined) rawBody.top_p = opts.top_p;
  if (opts.repeat_penalty !== undefined) {
    rawBody.frequency_penalty = Math.max(0, opts.repeat_penalty - 1);
    (rawBody as { options?: Record<string, unknown> }).options = { repeat_penalty: opts.repeat_penalty };
  }
  return rawBody;
}

/**
 * Streams OpenAI-compatible SSE `/chat/completions` deltas token by token.
 * Automatically falls back to non-streaming `callChatLlm()` if the provider
 * rejects streaming, returns JSON instead of SSE, or blocks CORS on localhost.
 */
export async function streamChatLlm(opts: StreamChatOptions): Promise<string> {
  const config = opts.config ?? loadLlmConfig();
  const inputTarget = opts.target ?? chatTarget(config);
  const target = resolveTarget(inputTarget);

  if (!target.baseUrl || !target.model) {
    throw new Error("No LLM endpoint or model configured.");
  }

  const compatBody = applyBodyCompat(buildChatBody(opts, target.model, true), target);
  const url = `${target.baseUrl.replace(/\/+$/, "")}/chat/completions`;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: target.headers,
      body: JSON.stringify(compatBody),
      signal: opts.signal,
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    // Fallback to non-streaming (which also handles localhost CORS proxy relay)
    const full = await callChatLlm(opts);
    opts.onToken(full, full);
    return full;
  }

  if (!res.ok) {
    const full = await callChatLlm(opts);
    opts.onToken(full, full);
    return full;
  }

  const contentType = res.headers.get("content-type") || "";
  if (!res.body || !contentType.includes("text/event-stream")) {
    const json = (await res.json().catch(() => null)) as {
      choices?: { message?: { content?: string } }[];
    } | null;
    if (json?.choices?.[0]?.message?.content) {
      const cleaned = cleanModelOutput(json.choices[0].message.content);
      opts.onToken(cleaned, cleaned);
      return cleaned;
    }
    const full = await callChatLlm(opts);
    opts.onToken(full, full);
    return full;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let raw = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: { delta?: { content?: string }; message?: { content?: string } }[];
          };
          const chunk = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? "";
          if (chunk) {
            raw += chunk;
            opts.onToken(chunk, raw);
          }
        } catch {
          /* ignore incomplete or non-JSON SSE keep-alive lines */
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return cleanModelOutput(raw);
}

export async function callChatLlm(opts: ChatClientOptions): Promise<string> {
  const config = opts.config ?? loadLlmConfig();
  const inputTarget = opts.target ?? chatTarget(config);
  const target = resolveTarget(inputTarget);

  if (!target.baseUrl || !target.model) {
    throw new Error("No LLM endpoint or model configured.");
  }

  const compatBody = applyBodyCompat(buildChatBody(opts, target.model, false), target);

  // 1. Try direct fetch first
  try {
    const res = await fetch(`${target.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: target.headers,
      body: JSON.stringify(compatBody),
      signal: opts.signal,
    });

    if (res.ok) {
      const json = (await res.json()) as {
        choices?: { message?: { content?: string; reasoning_content?: string } }[];
      };
      const msg = json.choices?.[0]?.message;
      const raw = msg?.content || "";
      return cleanModelOutput(raw);
    }
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    // If target is localhost / 127.0.0.1, fallback to server-side relay
    if (!/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(target.baseUrl)) {
      throw err;
    }
  }

  // 2. Local relay fallback (bypasses browser CORS for Unsloth, Ollama, vLLM)
  if (/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(target.baseUrl)) {
    const { proxyChatFn } = await import("./llm.functions");
    const raw = await proxyChatFn({
      data: {
        baseUrl: target.baseUrl,
        model: target.model,
        apiKey: target.apiKey,
        body: compatBody,
      },
    });
    return cleanModelOutput(raw);
  }

  throw new Error("Failed to communicate with LLM.");
}

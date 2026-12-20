import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isSafeLocalLlmUrl } from "./url-security";

const PING_TIMEOUT_MS = 5_000;
const CHAT_TIMEOUT_MS = 90_000;
const MAX_CHAT_RESPONSE_CHARS = 1_000_000;
const MAX_CATALOG_RESPONSE_CHARS = 512_000;

function isLocalhost(urlStr: string): boolean {
  return isSafeLocalLlmUrl(urlStr);
}

const PingInput = z.object({
  baseUrl: z.string().min(1),
  model: z.string().min(1),
  apiKey: z.string().optional(),
});

export const proxyPingFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => PingInput.parse(d))
  .handler(async ({ data }) => {
    if (!isLocalhost(data.baseUrl)) {
      return { ok: false, message: "Local relay only proxies localhost / 127.0.0.1 backends." };
    }
    const cleanBase = data.baseUrl.replace(/\/+$/, "");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (data.apiKey) headers.Authorization = `Bearer ${data.apiKey}`;

    try {
      // 1. Lightweight health check via GET /models (Zero inference, zero GPU slots occupied!)
      const modelsRes = await fetch(`${cleanBase}/models`, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
      if (modelsRes.ok) {
        return { ok: true, message: `Connected via local relay. Server is ready.` };
      }

      // 2. Fallback check for /v1/models if cleanBase doesn't have /v1
      const v1Res = await fetch(`${cleanBase}/v1/models`, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
      if (v1Res.ok) {
        return { ok: true, message: `Connected via local relay. Server is ready.` };
      }

      return { ok: false, message: `Server returned status ${modelsRes.status}` };
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) };
    }
  });

const ChatInput = z.object({
  baseUrl: z.string().min(1),
  model: z.string().min(1),
  apiKey: z.string().optional(),
  body: z.record(z.unknown()),
});

export const proxyChatFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => ChatInput.parse(d))
  .handler(async ({ data }) => {
    if (!isLocalhost(data.baseUrl)) {
      throw new Error("Local relay only proxies localhost / 127.0.0.1 backends.");
    }
    const cleanBase = data.baseUrl.replace(/\/+$/, "");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (data.apiKey) headers.Authorization = `Bearer ${data.apiKey}`;

    const res = await fetch(`${cleanBase}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(data.body),
      redirect: "manual",
      signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`${res.status} ${res.statusText} — ${txt.slice(0, 200)}`);
    }

    const rawText = (await res.text()).slice(0, MAX_CHAT_RESPONSE_CHARS);
    const json = JSON.parse(rawText) as { choices?: { message?: { content?: string; reasoning_content?: string } }[] };
    const msg = json.choices?.[0]?.message;
    const raw = msg?.content || "";
    return raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  });

const CatalogInput = z.object({
  baseUrl: z.string().min(1),
  apiKey: z.string().optional(),
});

export const proxyCatalogFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => CatalogInput.parse(d))
  .handler(async ({ data }) => {
    if (!isLocalhost(data.baseUrl)) {
      return { models: [] };
    }
    const cleanBase = data.baseUrl.replace(/\/+$/, "");
    const headers: Record<string, string> = {};
    if (data.apiKey) headers.Authorization = `Bearer ${data.apiKey}`;

    try {
      const res = await fetch(`${cleanBase}/models`, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
      });
      if (!res.ok) return { models: [] };
      const rawText = (await res.text()).slice(0, MAX_CATALOG_RESPONSE_CHARS);
      const json = JSON.parse(rawText) as { data?: Array<{ id?: string; context_length?: number }> };
      const rows = Array.isArray(json.data) ? json.data : [];
      return {
        models: rows.map((m) => ({
          id: String(m.id ?? ""),
          contextTokens: m.context_length,
        })).filter((m) => m.id),
      };
    } catch {
      return { models: [] };
    }
  });

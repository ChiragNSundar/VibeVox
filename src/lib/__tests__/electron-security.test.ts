import { describe, expect, it } from "vitest";
import security from "../../../electron/security.cjs";

const {
  isSafeExternalUrl,
  isAllowedTabNavigation,
  isAllowedPopupUrl,
  isAllowedPermission,
  sanitizeRatio,
  sanitizeWindowBounds,
} = security;

describe("electron/security.cjs", () => {
  it("allows only http/https for external URLs", () => {
    expect(isSafeExternalUrl("https://github.com/ChiragNSundar/VibeVox")).toBe(true);
    expect(isSafeExternalUrl("http://localhost:8080/library")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeExternalUrl("file:///C:/Windows/System32/cmd.exe")).toBe(false);
    expect(isSafeExternalUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeExternalUrl("not a url")).toBe(false);
  });

  it("restricts tab navigation strictly to each tab's origin/domains", () => {
    const localUrl = "http://127.0.0.1:54321";
    expect(isAllowedTabNavigation("vibevox", "http://127.0.0.1:54321/scribble", localUrl)).toBe(true);
    expect(isAllowedTabNavigation("vibevox", "http://127.0.0.1:9999/evil", localUrl)).toBe(false);
    expect(isAllowedTabNavigation("vibevox", "https://evil.example.com", localUrl)).toBe(false);

    expect(isAllowedTabNavigation("gemini", "https://gemini.google.com/app", localUrl)).toBe(true);
    expect(isAllowedTabNavigation("gemini", "https://accounts.google.com/signin", localUrl)).toBe(true);
    expect(isAllowedTabNavigation("gemini", "http://gemini.google.com/app", localUrl)).toBe(false);
    expect(isAllowedTabNavigation("gemini", "https://chatgpt.com", localUrl)).toBe(false);

    expect(isAllowedTabNavigation("chatgpt", "https://chatgpt.com/c/123", localUrl)).toBe(true);
    expect(isAllowedTabNavigation("chatgpt", "https://auth.openai.com/u/login", localUrl)).toBe(true);
    expect(isAllowedTabNavigation("chatgpt", "https://evil-chatgpt.com", localUrl)).toBe(false);
  });

  it("allows OAuth popups only on AI tabs with HTTPS trusted hosts", () => {
    expect(isAllowedPopupUrl("vibevox", "https://accounts.google.com")).toBe(false);
    expect(isAllowedPopupUrl("gemini", "https://accounts.google.com/o/oauth2/auth")).toBe(true);
    expect(isAllowedPopupUrl("chatgpt", "https://auth.openai.com/authorize")).toBe(true);
    expect(isAllowedPopupUrl("chatgpt", "https://attacker.example/login")).toBe(false);
    expect(isAllowedPopupUrl("gemini", "http://accounts.google.com")).toBe(false);
  });

  it("scopes permissions strictly by tab and origin", () => {
    const localUrl = "http://127.0.0.1:54321";
    expect(isAllowedPermission("vibevox", "media", localUrl, localUrl)).toBe(true);
    expect(isAllowedPermission("vibevox", "clipboard-read", localUrl, localUrl)).toBe(true);
    expect(isAllowedPermission("vibevox", "geolocation", localUrl, localUrl)).toBe(false);
    expect(isAllowedPermission("vibevox", "usb", localUrl, localUrl)).toBe(false);
    expect(isAllowedPermission("vibevox", "media", "https://evil.example", localUrl)).toBe(false);

    expect(isAllowedPermission("gemini", "media", "https://gemini.google.com/app", localUrl)).toBe(true);
    expect(isAllowedPermission("gemini", "clipboard-read", "https://gemini.google.com/app", localUrl)).toBe(false);
    expect(isAllowedPermission("gemini", "usb", "https://gemini.google.com/app", localUrl)).toBe(false);
    expect(isAllowedPermission("chatgpt", "clipboard-sanitized-write", "https://chatgpt.com", localUrl)).toBe(true);
    expect(isAllowedPermission("chatgpt", "media", "http://chatgpt.com", localUrl)).toBe(false);
  });

  it("clamps split ratio safely and ignores invalid values", () => {
    expect(sanitizeRatio(0.5)).toBe(0.5);
    expect(sanitizeRatio(0.1)).toBe(0.25);
    expect(sanitizeRatio(0.95)).toBe(0.75);
    expect(sanitizeRatio(Number.NaN)).toBeNull();
    expect(sanitizeRatio("0.5")).toBeNull();
  });

  it("recovers window bounds if saved position is off-screen", () => {
    const displays = [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }];
    expect(sanitizeWindowBounds({ x: 100, y: 100, width: 1280, height: 800 }, displays)).toEqual({
      x: 100,
      y: 100,
      width: 1280,
      height: 800,
    });
    expect(sanitizeWindowBounds({ x: -5000, y: -5000, width: 1200, height: 800 }, displays)).toEqual({
      width: 1200,
      height: 800,
    });
    expect(sanitizeWindowBounds({ x: 50, y: 50, width: 300, height: 200 }, displays)).toEqual({
      x: 50,
      y: 50,
      width: 960,
      height: 640,
    });
  });
});

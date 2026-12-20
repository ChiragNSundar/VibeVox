import { describe, expect, it } from "vitest";
import { isPublicHttpUrl, isSafeLocalLlmUrl } from "../url-security";
import { highlightLyrics } from "../rhyme-highlighter";
import security from "../../../electron/security.cjs";

describe("Security hardening", () => {
  describe("SSRF URL guards", () => {
    it("allows public HTTP(S) URLs", () => {
      expect(isPublicHttpUrl("https://example.com/lyrics")).toBe(true);
      expect(isPublicHttpUrl("http://genius.com/song-lyrics")).toBe(true);
    });

    it("blocks loopback, private RFC1918, cloud metadata, and non-HTTP schemes", () => {
      const blocked = [
        "file:///etc/passwd",
        "javascript:alert(1)",
        "http://localhost:8080/api",
        "http://127.0.0.1:1234/v1/models",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.1/internal",
        "http://172.16.5.10/admin",
        "http://192.168.1.1/router",
        "http://0.0.0.0:8080",
        "http://[::1]:8080",
        "http://[::ffff:127.0.0.1]:8080",
        "http://[::ffff:169.254.169.254]/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://printer.local/",
        "not-a-url",
      ];
      for (const u of blocked) {
        expect(isPublicHttpUrl(u), `expected blocked: ${u}`).toBe(false);
      }
    });

    it("restricts local LLM relay strictly to HTTP(S) loopback hosts", () => {
      expect(isSafeLocalLlmUrl("http://localhost:11434/v1")).toBe(true);
      expect(isSafeLocalLlmUrl("http://127.0.0.1:1234/v1")).toBe(true);
      expect(isSafeLocalLlmUrl("http://[::1]:1234/v1")).toBe(true);
      expect(isSafeLocalLlmUrl("https://localhost:8443/v1")).toBe(true);

      expect(isSafeLocalLlmUrl("file://localhost/etc/passwd")).toBe(false);
      expect(isSafeLocalLlmUrl("http://0.0.0.0:1234/v1")).toBe(false);
      expect(isSafeLocalLlmUrl("http://169.254.169.254/latest/meta-data/")).toBe(false);
      expect(isSafeLocalLlmUrl("https://evil.example.com/v1")).toBe(false);
    });
  });

  describe("XSS escaping in highlightLyrics", () => {
    it("escapes script tags, event handlers, and quotes in lyrics", () => {
      const lines = [
        '<script>alert("xss")</script>',
        '<img src=x onerror="alert(1)"> night sky',
      ];
      const highlighted = highlightLyrics(lines, "standard");
      const joined = highlighted.map((r) => r.html).join("\n");
      expect(joined).not.toContain("<script>");
      expect(joined).not.toContain("<img ");
      expect(joined).toContain("&lt;script&gt;");
      expect(joined).toContain("&lt;img");
      expect(joined).toContain("&quot;xss&quot;");
    });
  });

  describe("Electron download extension guard", () => {
    it("blocks dangerous executable/script extensions and allows safe studio exports", () => {
      expect(security.isDangerousDownloadFilename("dropper.exe")).toBe(true);
      expect(security.isDangerousDownloadFilename("payload.PS1")).toBe(true);
      expect(security.isDangerousDownloadFilename("script.bat")).toBe(true);
      expect(security.isDangerousDownloadFilename("loader.dll")).toBe(true);
      expect(security.isDangerousDownloadFilename("evil.hta")).toBe(true);
      expect(security.isDangerousDownloadFilename("")).toBe(true);

      expect(security.isDangerousDownloadFilename("my-track-lyrics.pdf")).toBe(false);
      expect(security.isDangerousDownloadFilename("vibevox-backup.json")).toBe(false);
      expect(security.isDangerousDownloadFilename("verse.md")).toBe(false);
      expect(security.isDangerousDownloadFilename("take-1.wav")).toBe(false);
    });
  });
});

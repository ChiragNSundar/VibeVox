import { useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ShieldCheck, Download, Upload, Lock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  buildBackupPayload,
  serializeBackup,
  parseBackup,
  restoreBackupPayload,
  isEncryptedVvx,
  triggerVvxDownload,
} from "@/lib/encrypted-backup";

export function BackupRestorePanel() {
  const [exportPassphrase, setExportPassphrase] = useState("");
  const [includeApiKeys, setIncludeApiKeys] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [pendingRaw, setPendingRaw] = useState<string | null>(null);
  const [pendingName, setPendingName] = useState("");
  const [importPassphrase, setImportPassphrase] = useState("");
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function handleExport() {
    setExporting(true);
    try {
      const payload = await buildBackupPayload({ includeApiKeys });
      const text = await serializeBackup(payload, exportPassphrase);
      triggerVvxDownload(text);
      toast.success(
        exportPassphrase.trim()
          ? "Encrypted .vvx backup exported (AES-256-GCM)"
          : "Backup .vvx exported",
      );
      setExportPassphrase("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  }

  async function executeRestore(raw: string, passphrase?: string) {
    setRestoring(true);
    try {
      const payload = await parseBackup(raw, passphrase);
      const summary = await restoreBackupPayload(payload);
      toast.success(
        `Restored ${summary.tracks} tracks, ${summary.journal} journal, ${summary.snapshots} snapshots, ${summary.chatNotes} notes`,
      );
      setPendingRaw(null);
      setPendingName("");
      setImportPassphrase("");
      setNeedsPassphrase(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setRestoring(false);
    }
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    if (isEncryptedVvx(text)) {
      setPendingRaw(text);
      setPendingName(file.name);
      setNeedsPassphrase(true);
      setImportPassphrase("");
    } else {
      await executeRestore(text);
    }
  }

  return (
    <Card className="p-6 space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold">Encrypted Local Backup (.vvx)</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            Export or restore all tracks, audio takes, VibeLyrics drafts, snapshots, Journal entries, Style Memory, and Chat notes in one archive. Optional AES-256-GCM encryption via PBKDF2-SHA256 (210,000 rounds).
          </p>
        </div>
      </div>

      {/* Export section */}
      <div className="space-y-3 rounded-md border border-border/50 bg-muted/20 p-4">
        <div className="space-y-2">
          <Label htmlFor="vvx-passphrase" className="text-xs flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            Encryption passphrase (optional — recommended)
          </Label>
          <Input
            id="vvx-passphrase"
            type="password"
            value={exportPassphrase}
            onChange={(e) => setExportPassphrase(e.target.value)}
            placeholder="Leave blank for plain .vvx, or enter a passphrase for AES-256-GCM"
            className="h-9 text-sm"
            autoComplete="new-password"
          />
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <Checkbox
              checked={includeApiKeys}
              onCheckedChange={(v) => setIncludeApiKeys(v === true)}
            />
            Include stored provider API keys
          </label>

          <Button size="sm" onClick={handleExport} disabled={exporting} className="gap-1.5">
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Export .vvx Backup
          </Button>
        </div>
      </div>

      {/* Restore section */}
      <div className="space-y-3 rounded-md border border-border/50 bg-muted/20 p-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".vvx,.json"
          className="hidden"
          onChange={(e) => {
            handleFileSelected(e.target.files?.[0]);
            e.target.value = "";
          }}
        />

        {!needsPassphrase ? (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-xs text-muted-foreground">
              Restore merges entries safely without overwriting existing tracks.
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={restoring}
              onClick={() => fileInputRef.current?.click()}
              className="gap-1.5"
            >
              {restoring ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Restore from .vvx
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-foreground">
              <span className="font-medium">{pendingName}</span> is encrypted. Enter its passphrase to restore:
            </p>
            <div className="flex items-center gap-2">
              <Input
                type="password"
                value={importPassphrase}
                onChange={(e) => setImportPassphrase(e.target.value)}
                placeholder="Backup passphrase…"
                className="h-9 text-sm"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && pendingRaw) {
                    executeRestore(pendingRaw, importPassphrase);
                  }
                }}
              />
              <Button
                size="sm"
                disabled={restoring || !importPassphrase.trim()}
                onClick={() => pendingRaw && executeRestore(pendingRaw, importPassphrase)}
              >
                Decrypt & Restore
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPendingRaw(null);
                  setPendingName("");
                  setNeedsPassphrase(false);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

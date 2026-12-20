import { useEffect, useCallback, useState } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";

/**
 * Keyboard shortcut definitions.
 * Each shortcut maps a key combo to an action.
 */
export interface ShortcutDef {
  /** Unique id for the shortcut */
  id: string;
  /** Human-readable label shown in overlay */
  label: string;
  /** Category for grouping in the overlay */
  group: "Global" | "Studio" | "Live" | "Editor";
  /** The keyboard key (e.g. "n", "r", "/") */
  key: string;
  /** Modifier keys */
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** Action to run. Return `true` to prevent default browser behavior. */
  action: () => boolean | void;
}

/** All registered shortcuts. Exported so the overlay can read them. */
export const SHORTCUTS: Omit<ShortcutDef, "action">[] = [
  { id: "command-palette",group: "Global",  key: "k",      ctrl: true, label: "Command palette" },
  { id: "new-track",     group: "Global",  key: "n",      ctrl: true, label: "New track" },
  { id: "go-library",    group: "Global",  key: "l",      ctrl: true, shift: true, label: "Go to Library" },
  { id: "go-live",       group: "Global",  key: "l",      alt: true, label: "Go to Live studio" },
  { id: "go-scribble",   group: "Global",  key: "s",      alt: true, label: "Go to VibeLyrics" },
  { id: "go-journal",    group: "Global",  key: "j",      alt: true, label: "Go to Journal" },
  { id: "go-references", group: "Global",  key: "r",      alt: true, label: "Go to References" },
  { id: "go-connect",    group: "Global",  key: "c",      alt: true, label: "Go to Connect AI" },
  { id: "go-settings",   group: "Global",  key: ",",      ctrl: true, label: "Go to Settings" },
  { id: "show-shortcuts",group: "Global",  key: "?",      label: "Show keyboard shortcuts" },
  { id: "search-focus",  group: "Global",  key: "/",      label: "Focus search bar" },
  // Studio (VibeLyrics / Scribble)
  { id: "scribble-ghostwrite", group: "Studio", key: "Enter", ctrl: true, label: "AI Ghostwrite next bar" },
  { id: "scribble-metronome",  group: "Studio", key: "m",     alt: true,  label: "Toggle metronome" },
  { id: "scribble-export-pdf", group: "Studio", key: "e",     ctrl: true, shift: true, label: "Export aesthetic PDF" },
  // Live Studio
  { id: "live-record",    group: "Live",   key: "Space", alt: true,  label: "Toggle punch-in recording" },
  // Editor
  { id: "editor-save",    group: "Editor", key: "s",     ctrl: true, label: "Save / commit snapshot" },
  { id: "editor-bulk",    group: "Editor", key: "b",     alt: true,  label: "Toggle bulk rewrite bar" },
];

/**
 * Hook: registers global keyboard shortcuts.
 * Provide `onToggleOverlay` to control the shortcuts overlay modal.
 * Provide `onToggleCommandPalette` to control the Command Palette modal.
 */
export function useShortcuts(opts: {
  onToggleOverlay?: () => void;
  onToggleCommandPalette?: () => void;
  /** Custom shortcuts to add on top of the defaults (e.g. page-specific) */
  extra?: ShortcutDef[];
} = {}) {
  const navigate = useNavigate();

  const handler = useCallback(
    (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isEditing =
        tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;

      const ctrl = e.ctrlKey || e.metaKey;
      const shift = e.shiftKey;
      const alt = e.altKey;
      const key = e.key.toLowerCase();

      // Special: "?" always works (shift+/)
      if (e.key === "?" && !ctrl && !alt && !shift) {
        if (!isEditing) {
          e.preventDefault();
          opts.onToggleOverlay?.();
          return;
        }
      }

      // Special: Ctrl+K / Cmd+K always toggles Command Palette
      if (ctrl && !shift && !alt && key === "k") {
        e.preventDefault();
        opts.onToggleCommandPalette?.();
        return;
      }

      // Allow Ctrl+Enter and Ctrl+S through even when editing in a textarea
      const isAllowedWhileEditing = (key === "enter" && ctrl) || (key === "s" && ctrl);
      if (isEditing && e.key !== "Escape" && !isAllowedWhileEditing) return;

      // Built-in global shortcuts
      if (ctrl && !shift && !alt && key === "n") {
        e.preventDefault();
        navigate({ to: "/new" });
        return;
      }
      if (ctrl && shift && !alt && key === "l") {
        e.preventDefault();
        navigate({ to: "/library" });
        return;
      }
      if (alt && !ctrl && !shift && key === "l") {
        e.preventDefault();
        navigate({ to: "/live" });
        return;
      }
      if (alt && !ctrl && !shift && key === "s") {
        e.preventDefault();
        navigate({ to: "/scribble" });
        return;
      }
      if (alt && !ctrl && !shift && key === "j") {
        e.preventDefault();
        navigate({ to: "/journal" });
        return;
      }
      if (alt && !ctrl && !shift && key === "r") {
        e.preventDefault();
        navigate({ to: "/references" });
        return;
      }
      if (alt && !ctrl && !shift && (key === "c" || key === "k")) {
        e.preventDefault();
        navigate({ to: "/connect" });
        return;
      }
      if (ctrl && !shift && !alt && key === ",") {
        e.preventDefault();
        navigate({ to: "/settings" });
        return;
      }

      // Run extra page-specific shortcuts
      if (opts.extra) {
        for (const s of opts.extra) {
          if (
            key === s.key.toLowerCase() &&
            !!s.ctrl === ctrl &&
            !!s.shift === shift &&
            !!s.alt === alt
          ) {
            const result = s.action();
            if (result !== false) e.preventDefault();
            return;
          }
        }
      }
    },
    [navigate, opts],
  );

  useEffect(() => {
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handler]);
}

/**
 * SSR-safe platform detection for shortcut modifier labels.
 * Defaults to `false` during SSR/initial render, then updates inside `useEffect`.
 */
export function useIsMac(): boolean {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    setIsMac(/mac|iphone|ipad/i.test(navigator.userAgent));
  }, []);
  return isMac;
}

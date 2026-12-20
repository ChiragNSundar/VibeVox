# Consistent Platform-Aware Command Palette Shortcut Labels

Written against: 13a93012f7e34b57920280e857b350dfd46c5ec7

## Evidence chain

- Surface:
  - `src/routes/_app.tsx:90-102` (desktop header `Search…` button)
  - `src/components/CommandPalette.tsx:51-54, 92-94` (search input keycap)
  - `src/components/KeyboardShortcutsOverlay.tsx:21-36, 73-91` (shortcuts dialog)
- Problem: The exact same action (`command-palette`, bound to `e.ctrlKey || e.metaKey` + `k` in `src/hooks/use-shortcuts.ts:68,83`) displays contradictory modifier glyphs across the mounted `AppShell`:
  - `src/routes/_app.tsx:95` sets `title="Search commands and tracks (Ctrl+K)"` while line 100 hardcodes `<kbd>⌘K</kbd>` on the very same `<Button>`.
  - `src/components/CommandPalette.tsx:51-54,93` checks `isMac` via `useMemo` and renders `{isMac ? "⌘K" : "Ctrl+K"}` (which also evaluates `false` on SSR and `true` on Mac client hydration).
  - `src/components/KeyboardShortcutsOverlay.tsx:23` always outputs `"Ctrl"` for every `s.ctrl` shortcut regardless of OS.
- Design evidence:
  - `src/hooks/use-shortcuts.ts:27` defines `{ id: "command-palette", group: "Global", key: "k", ctrl: true, label: "Command palette" }`, and line 68 binds `const ctrl = e.ctrlKey || e.metaKey`.
  - `src/components/CommandPalette.tsx:51-54,93` establishes the platform-aware `isMac ? "⌘K" : "Ctrl+K"` convention.
  - `AGENTS.md` states: "All browser-only APIs (`window`, `localStorage`, OPFS, `navigator.storage`) must run inside `useEffect`, event handlers, `<ClientOnly>`, or behind `useHydrated()` — never at module scope."
- Owner: `src/hooks/use-shortcuts.ts` (shared shortcut definitions & hook), consumed by `src/routes/_app.tsx`, `src/components/CommandPalette.tsx`, and `src/components/KeyboardShortcutsOverlay.tsx`.
- Scope and affected surfaces: Header Search trigger tooltip + keycap (`_app.tsx`), Command Palette keycap (`CommandPalette.tsx`), and all `ctrl: true` shortcut rows in `KeyboardShortcutsOverlay.tsx`.
- Uncertainty: None.

## Design decision

Add one tiny SSR-safe `useIsMac()` hook to the existing shortcut owner (`src/hooks/use-shortcuts.ts`), defaulting to `false` on SSR/first render and updating inside `useEffect` from `navigator.userAgent`. Reuse `useIsMac()` in `AppShell` (`src/routes/_app.tsx`), `CommandPalette` (`src/components/CommandPalette.tsx`), and `KeyboardShortcutsOverlay` (`src/components/KeyboardShortcutsOverlay.tsx`) so all three display identical platform-appropriate modifier labels (`⌘` on macOS/iOS, `Ctrl` elsewhere) with zero SSR hydration mismatch.

## Reuse

- Existing module owner: `src/hooks/use-shortcuts.ts` (already imported by `src/routes/_app.tsx` and `src/components/KeyboardShortcutsOverlay.tsx`)
- Existing platform regex: `/mac|iphone|ipad/i.test(navigator.userAgent)` (`src/components/CommandPalette.tsx:53`)
- Exemplar: `src/components/CommandPalette.tsx:92-94`

No new file is needed; `useIsMac` belongs in `src/hooks/use-shortcuts.ts` because all three consumers render shortcut hints governed by that module, and placing it in `use-shortcuts.ts` avoids duplicating platform detection across three components or creating a separate single-function file.

## Changes

1. `src/hooks/use-shortcuts.ts`
   - Change: Export `useIsMac()`:
     ```ts
     export function useIsMac(): boolean {
       const [isMac, setIsMac] = useState(false);
       useEffect(() => {
         setIsMac(/mac|iphone|ipad/i.test(navigator.userAgent));
       }, []);
       return isMac;
     }
     ```
     (Import `useState` alongside `useEffect, useCallback` on line 1.)
   - Preserve: All `SHORTCUTS` definitions and `useShortcuts` key handling behavior.
   - Verify: Returns `false` during SSR and first render, then `true` in `useEffect` on macOS/iOS user agents and `false` elsewhere.

2. `src/routes/_app.tsx`
   - Change:
     - Import `useIsMac` from `@/hooks/use-shortcuts` (`line 11`).
     - In `AppShell`, call `const isMac = useIsMac(); const cmdKLabel = isMac ? "⌘K" : "Ctrl+K";`.
     - Replace `title="Search commands and tracks (Ctrl+K)"` (`line 95`) with ``title={`Search commands and tracks (${cmdKLabel})`}``.
     - Replace hardcoded `⌘K` (`line 100`) with `{cmdKLabel}`.
   - Preserve: Button visibility (`hidden xl:flex`), icon, styling, and `onClick` handler.
   - Verify: Header button tooltip and visible `<kbd>` always show the exact same shortcut string on every platform.

3. `src/components/CommandPalette.tsx`
   - Change:
     - Import `useIsMac` from `@/hooks/use-shortcuts`.
     - Remove the local `isMac` `useMemo` (`lines 51-54`) and `useMemo` import if unused (`line 2`).
     - Call `const isMac = useIsMac();`.
   - Preserve: `{isMac ? "⌘K" : "Ctrl+K"}` rendering (`line 93`), dialog behavior, and recent-track loading.
   - Verify: No SSR/client mismatch on macOS; renders `⌘K` on macOS/iOS and `Ctrl+K` elsewhere, matching `_app.tsx`.

4. `src/components/KeyboardShortcutsOverlay.tsx`
   - Change:
     - Import `useIsMac` from `@/hooks/use-shortcuts` (`line 2`).
     - Remove unused `useState` import (`line 1`) if unused.
     - Update `formatKeys(s, isMac)` (`lines 21-36`) to push `isMac ? "⌘" : "Ctrl"` when `s.ctrl` is true (`line 23`).
     - Call `const isMac = useIsMac();` inside `KeyboardShortcutsOverlay` and pass it to `formatKeys(s, isMac)` (`line 74`).
   - Preserve: Grouping (`Global`, `Studio`, `Live`, `Editor`), key prettification (`Enter`, `Space`, `,`, `/`, `?`), and overlay styling.
   - Verify: On macOS/iOS, `Command palette` shows `⌘` + `K` (and all other `ctrl: true` bindings show `⌘`); on Windows/Linux, they show `Ctrl` + `K`.

## Scope

- Inherit: Every route under `src/routes/_app/` that mounts `AppShell`, `CommandPalette`, and `KeyboardShortcutsOverlay`.
- Verify: `src/components/__tests__/CommandPalette.test.tsx` continues to pass; confirm both mocked Mac and non-Mac user agents render consistent labels across all three components.
- Exclude: `src/components/track/TrackToolbar.tsx` (`⌘/Ctrl+Z` tooltip copy on a separate route surface), `src/hooks/use-shortcuts.ts` key bindings themselves, and non-modifier shortcut labels (`Alt`, `Shift`).

## Validation

- Product: On Windows/Linux and on macOS (or via spoofed `navigator.userAgent`), inspect the header Search button tooltip + keycap, open Command Palette (`Ctrl+K` / `⌘K`), and open Keyboard Shortcuts (`?`). All three agree on `Ctrl` vs `⌘`.
- Interface: Desktop `xl` viewport (where the labeled Search button renders), `CommandPalette` modal open, and `KeyboardShortcutsOverlay` modal open. Verify no React hydration warnings appear in the console during SSR reload.
- System: Confirm `useIsMac` is the single platform-detection helper shared by `_app.tsx`, `CommandPalette.tsx`, and `KeyboardShortcutsOverlay.tsx` — no duplicate `isMac` checks remain in those files.
- Repository: `npm run test` (or `bunx vitest run`) and `bun run typecheck` (or `npx tsgo --noEmit`) → all tests pass with zero type errors.

## Stop conditions

- Stop if `useShortcuts` bindings change from `e.ctrlKey || e.metaKey` to platform-exclusive modifier matching.
- Stop if existing unit tests in `CommandPalette.test.tsx` or any other test fail because `useIsMac` runs inside `useEffect` rather than synchronously (use `waitFor` only if a new test asserts macOS rendering).

## Design documentation

- After acceptance and validation: None (no `DESIGN.md` currently exists in the repository).

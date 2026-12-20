# Command Palette Selected-Row Token Pairing

Written against: 13a93012f7e34b57920280e857b350dfd46c5ec7

## Evidence chain

- Surface: `src/components/CommandPalette.tsx` (mounted globally by `AppShell` in `src/routes/_app.tsx:193-196`)
- Problem: When a row in `CommandPalette` is selected via keyboard navigation or pointer hover (`aria-selected="true"`), the row switches its background to warm amber `bg-accent` (`oklch(0.78 0.13 60)`) and its text label to dark `text-accent-foreground` (`oklch(0.18 0.02 60)`), but child icons (`<Icon>`, `<FileText>`) remain pinned to `text-muted-foreground` (`oklch(0.68 0.01 90)`, only `0.10` lightness from `--accent`) and the Recent Tracks status pill remains pinned to `text-muted-foreground bg-muted/50 border-border/40`, overriding the selected row's foreground token.
- Design evidence:
  - `src/styles.css:50-52` and `src/styles.css:72-74` define `--accent: oklch(0.78 0.13 60)`, `--accent-foreground: oklch(0.18 0.02 60)`, and `--muted-foreground: oklch(0.68 0.01 90)`.
  - `src/components/ui/button.tsx:15,17`, `src/components/ui/dropdown-menu.tsx:85`, and `src/components/ui/select.tsx:114` pair `bg-accent` with `text-accent-foreground` and allow child SVGs to inherit `currentColor` (`accent-foreground`) rather than overriding with `text-muted-foreground`.
  - `cmdk` (`node_modules/cmdk/dist/index.mjs`) renders both `aria-selected` and `data-selected` booleans on `Command.Item`.
- Owner: `src/components/CommandPalette.tsx`
- Scope and affected surfaces: All three groups inside `CommandPalette` — Navigation (`lines 110-121`), Actions (`lines 133-151`), and Recent Tracks (`lines 162-178`) — across every route under `src/routes/_app/`.
- Uncertainty: None for `CommandPalette`. (`src/components/ui/multi-select.tsx:355` shows a similar `text-muted-foreground` on optional `opt.icon` under `bg-accent`, though its current caller `StyleBriefForm.tsx` passes no icons or badges; it is intentionally excluded from this plan.)

## Design decision

Preserve the muted resting presentation of row icons and status pills, and switch them to the active `--accent-foreground` token family when their parent `Command.Item` is selected by adding `group` to each `Command.Item` and applying `group-aria-selected:` utility classes to its icon and status pill. This resolves the root token-pairing override inside `CommandPalette.tsx` without introducing new tokens, variants, or wrapper primitives.

## Reuse

- `--accent` / `bg-accent` and `--accent-foreground` / `text-accent-foreground` (`src/styles.css:51-52, 73-74`)
- `--muted-foreground` / `text-muted-foreground`, `--muted` / `bg-muted`, `--border` / `border-border` (`src/styles.css:49-50, 55, 71-72, 77`)
- Exemplar: `src/components/ui/dropdown-menu.tsx:85` (`focus:bg-accent focus:text-accent-foreground` with child SVGs adopting `accent-foreground`)

No new primitive is required; existing Tailwind `group` + `group-aria-selected:` utilities and repository semantic tokens express the active-state pairing directly.

## Changes

1. `src/components/CommandPalette.tsx`
   - Change:
     - Navigation `Command.Item` (`line 116`): prepend `group ` to its `className`.
     - Navigation `<Icon>` (`line 118`): update `className` from `"h-4 w-4 shrink-0 text-muted-foreground"` to `"h-4 w-4 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground transition-colors"`.
     - Actions `Command.Item` (`line 146`): prepend `group ` to its `className`.
     - Actions `<Icon>` (`line 148`): update `className` from `"h-4 w-4 shrink-0 text-muted-foreground"` to `"h-4 w-4 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground transition-colors"`.
     - Recent Tracks `Command.Item` (`line 170`): prepend `group ` to its `className`.
     - Recent Tracks `<FileText>` (`line 172`): update `className` from `"h-4 w-4 shrink-0 text-muted-foreground"` to `"h-4 w-4 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground transition-colors"`.
     - Recent Tracks status `<span>` (`line 174`): update `className` from `"shrink-0 rounded px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground bg-muted/50 border border-border/40"` to `"shrink-0 rounded px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground bg-muted/50 border border-border/40 group-aria-selected:text-accent-foreground group-aria-selected:bg-accent-foreground/10 group-aria-selected:border-accent-foreground/20 transition-colors"`.
   - Preserve: Resting colors (`text-muted-foreground`, `bg-muted/50`, `border-border/40`), row padding/gap/radius, `aria-selected:bg-accent aria-selected:text-accent-foreground`, search header styling, command actions, and track loading behavior.
   - Verify: Moving keyboard focus (`ArrowDown` / `ArrowUp`) or hovering across Navigation, Actions, and Recent Tracks items switches the icon and track status pill cleanly onto `accent-foreground` over the amber `bg-accent` row, and reverts them to `muted-foreground` when deselected.

## Scope

- Inherit: Every route wrapped by `src/routes/_app.tsx` that opens `CommandPalette`.
- Verify: `src/components/__tests__/CommandPalette.test.tsx` (confirm existing tests continue to pass).
- Exclude: `src/components/ui/multi-select.tsx`, `src/styles.css` token values, `CommandPalette` keyboard bindings or track-loading logic, and dialog shell layout.

## Validation

- Product: Open the Command Palette (`Ctrl+K` / `⌘K` or header search button), navigate through Navigation, Actions, and Recent Tracks with arrow keys and pointer hover, and confirm selected items remain clear and cohesive before executing a selection.
- Interface: Check resting vs `aria-selected="true"` states on all three groups, long truncated track titles beside status pills (`truncate` + `shrink-0`), and narrow mobile dialog width.
- System: Confirm no new color literals or parallel selection classes are introduced; only `--accent` and `--accent-foreground` semantic tokens are used.
- Repository: `npm run test` (or `bunx vitest run`) and `bun run typecheck` (or `npx tsgo --noEmit` / project typecheck) → `CommandPalette.test.tsx` passes with zero new errors.

## Stop conditions

- Stop if `cmdk` version or wrapper changes stop setting `aria-selected="true"` on `Command.Item` (verify whether `data-selected` is used instead).
- Stop if `--accent` / `--accent-foreground` values in `src/styles.css` are modified before execution.

## Design documentation

- After acceptance and validation: None (no `DESIGN.md` currently exists in the repository).

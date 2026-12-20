# VibeLyrics Desktop Nav Hover Token Alignment

Written against: 13a93012f7e34b57920280e857b350dfd46c5ec7

## Evidence chain

- Surface: `src/routes/_app.tsx:69-89` (desktop navigation bar, `hidden lg:flex`)
- Problem: On every authenticated route except `/scribble`, the desktop `VibeLyrics` nav `<Button>` renders with `variant="ghost"` and `className="text-xs font-semibold text-amber-300 hover:text-amber-200"`, plus `<Icon className="h-3.5 w-3.5 mr-1.5 text-amber-400" />`. Because `Button` merges classes via `twMerge`, `hover:text-amber-200` replaces the `ghost` variant's `hover:text-accent-foreground` while leaving `hover:bg-accent` intact — resulting in pale `amber-200` text and an `amber-400` icon over bright warm amber `bg-accent` (`oklch(0.78 0.13 60)`) on hover.
- Design evidence:
  - `src/components/ui/button.tsx:17` defines `ghost: "hover:bg-accent hover:text-accent-foreground"`.
  - `src/components/ui/button.tsx:43` merges `className` through `cn(...)` (`twMerge` in `src/lib/utils.ts:4-6`), so `hover:text-amber-200` strips `hover:text-accent-foreground`.
  - `src/styles.css:51-52` and `src/styles.css:73-74` define `--accent: oklch(0.78 0.13 60)` paired with `--accent-foreground: oklch(0.18 0.02 60)`.
- Owner: `src/routes/_app.tsx`
- Scope and affected surfaces: Desktop navigation bar on all routes rendered inside `AppShell` (`/_app/*`).
- Uncertainty: None.

## Design decision

Preserve the `VibeLyrics` resting amber highlight (`font-semibold text-amber-300` and `text-amber-400` icon) and scope `hover:text-amber-200` strictly to the active route (`variant="secondary"`, where hover sits on dark `bg-secondary/80`). On the `ghost` (inactive) state, remove the `hover:text-amber-200` override so `Button`'s `hover:text-accent-foreground` pairs with `hover:bg-accent`, and switch the child icon to `accent-foreground` on hover via `group` + `group-hover:text-accent-foreground`.

## Reuse

- `Button` `ghost` (`hover:bg-accent hover:text-accent-foreground`) and `secondary` (`bg-secondary text-secondary-foreground hover:bg-secondary/80`) variants (`src/components/ui/button.tsx:16-17`)
- `--accent` / `--accent-foreground` tokens (`src/styles.css:51-52, 73-74`)
- Exemplar: Sibling nav items rendered by the exact same `NAV_ITEMS.map` loop in `src/routes/_app.tsx:69-89` (which inherit `hover:text-accent-foreground` on `ghost` hover).

No new primitive or token is required.

## Changes

1. `src/routes/_app.tsx` (`lines 69-88`)
   - Change:
     - Compute `const isActive = currentPath.startsWith(item.to);` alongside `const isVibe = item.to === "/scribble";`.
     - Pass `variant={isActive ? "secondary" : "ghost"}` to `<Button>`.
     - Update `<Button>` `className` from:
       `` `text-xs ${isVibe ? "font-semibold text-amber-300 hover:text-amber-200" : ""}` ``
       to:
       `` `group text-xs ${isVibe ? (isActive ? "font-semibold text-amber-300 hover:text-amber-200" : "font-semibold text-amber-300") : ""}` ``
     - Update `<Icon>` `className` from:
       `` `h-3.5 w-3.5 mr-1.5 ${isVibe ? "text-amber-400" : ""}` ``
       to:
       `` `h-3.5 w-3.5 mr-1.5 ${isVibe ? (isActive ? "text-amber-400" : "text-amber-400 group-hover:text-accent-foreground") : ""}` ``
   - Preserve: Resting amber highlight on `VibeLyrics`, active-route `secondary` look on `/scribble`, `NEW` badge layout, and all other `NAV_ITEMS` buttons.
   - Verify:
     - On `/library` (inactive `VibeLyrics`, `variant="ghost"`): resting state shows amber text/icon; hovering applies `bg-accent` with dark `text-accent-foreground` on both text and `<Icon>`.
     - On `/scribble` (active `VibeLyrics`, `variant="secondary"`): resting state shows dark `bg-secondary` with amber text/icon; hovering keeps `bg-secondary/80` with `amber-200` text and `amber-400` icon.

## Scope

- Inherit: All desktop (`>= lg`) views under `src/routes/_app/`.
- Verify: Active state on `/scribble` and inactive state on `/library` (and any other `/_app/*` route).
- Exclude: Mobile menu (`src/routes/_app.tsx:155-180`), `Button` primitive (`src/components/ui/button.tsx`), `NEW` badge styling, and `src/styles.css` tokens.

## Validation

- Product: Hover `VibeLyrics` in the desktop header from `/library` and from `/scribble`; label and icon remain clearly legible in both states and click navigates to `/scribble`.
- Interface: Desktop viewports (`lg` and `xl`) in dark mode, both inactive (`ghost`) and active (`secondary`) states, resting and hovered.
- System: Confirm `Button`'s `ghost` `hover:bg-accent hover:text-accent-foreground` contract is no longer broken by a `hover:text-*` override in `_app.tsx`.
- Repository: `bun run typecheck` (or `npx tsgo --noEmit`) and `npm run test` (or `bunx vitest run`) → zero errors/regressions.

## Stop conditions

- Stop if `src/components/ui/button.tsx` changes the `ghost` hover tokens before execution.
- Stop if visual inspection reveals the `NEW` badge (`bg-amber-500/20 text-amber-300 border-amber-500/40`) needs its own `group-hover:` adjustment — record it as a separate finding rather than widening this plan silently.

## Design documentation

- After acceptance and validation: None (no `DESIGN.md` currently exists in the repository).

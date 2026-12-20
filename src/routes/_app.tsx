import { createFileRoute, Outlet, Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Mic, Library as LibraryIcon, Plus, Settings as SettingsIcon,
  Cpu, Fingerprint as FingerprintIcon, Radio, Menu, X, Brain as BrainIcon, PenLine as ScribbleIcon, Sparkles, BookOpen, BarChart3, Search, MessageSquare,
} from "lucide-react";
import { LocalStatusPill } from "@/components/LocalStatusPill";
import { KeyboardShortcutsOverlay } from "@/components/KeyboardShortcutsOverlay";
import { CommandPalette } from "@/components/CommandPalette";
import { useShortcuts, useIsMac } from "@/hooks/use-shortcuts";
import { NotificationProvider } from "@/hooks/use-notifications";
import { NotificationCenter } from "@/components/NotificationCenter";

export const Route = createFileRoute("/_app")({
  component: AppShell,
});

const NAV_ITEMS = [
  { to: "/library",    icon: LibraryIcon,      label: "Library" },
  { to: "/scribble",   icon: Sparkles,         label: "VibeLyrics", badge: "NEW" },
  { to: "/chat",       icon: MessageSquare,    label: "Chat" },
  { to: "/journal",    icon: BookOpen,         label: "Journal" },
  { to: "/stats",      icon: BarChart3,        label: "Stats" },
  { to: "/brain",      icon: BrainIcon,        label: "Brain" },
  { to: "/references", icon: FingerprintIcon,  label: "References" },
  { to: "/connect",    icon: Cpu,              label: "Connect" },
  { to: "/settings",   icon: SettingsIcon,     label: "Settings" },
  { to: "/live",       icon: Radio,            label: "Live" },
] as const;

const ONBOARDING_KEY = "voxscript:onboarding-complete";

function AppShell() {
  const navigate = useNavigate();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isMac = useIsMac();
  const cmdKLabel = isMac ? "⌘K" : "Ctrl+K";

  useShortcuts({
    onToggleOverlay: () => setShortcutsOpen((p) => !p),
    onToggleCommandPalette: () => setCommandPaletteOpen((p) => !p),
  });

  const routerState = useRouterState();
  const currentPath = routerState.location.pathname;

  // Onboarding first-visit guard: redirect new users landing on / or /library to onboarding
  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    const completed = localStorage.getItem(ONBOARDING_KEY);
    if (!completed && (currentPath === "/" || currentPath === "/library")) {
      navigate({ to: "/onboarding" });
    }
  }, [currentPath, navigate]);

  return (
    <NotificationProvider>
      <div className="min-h-dvh overflow-x-clip">
        <header className="border-b sticky top-0 z-40 bg-background/80 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2">
            <Link to="/library" className="flex items-center gap-2 shrink-0">
              <Mic className="h-5 w-5 text-primary" aria-hidden="true" />
              <span className="font-display font-semibold">VibeVox</span>
            </Link>

            {/* Desktop nav */}
            <nav className="hidden lg:flex items-center gap-1">
              <LocalStatusPill />
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = currentPath.startsWith(item.to);
                const isVibe = item.to === "/scribble";
                return (
                  <Link key={item.to} to={item.to}>
                    <Button
                      variant={isActive ? "secondary" : "ghost"}
                      size="sm"
                      className={`group text-xs ${isVibe ? (isActive ? "font-semibold text-amber-300 hover:text-amber-200" : "font-semibold text-amber-300") : ""}`}
                    >
                      <Icon className={`h-3.5 w-3.5 mr-1.5 ${isVibe ? (isActive ? "text-amber-400" : "text-amber-400 group-hover:text-accent-foreground") : ""}`} aria-hidden="true" />
                      {item.label}
                      {"badge" in item && (
                        <span className="ml-1 text-[9px] font-mono px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                          {item.badge}
                        </span>
                      )}
                    </Button>
                  </Link>
                );
              })}
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-2 px-2.5 text-xs text-muted-foreground hover:text-foreground hidden xl:flex"
                onClick={() => setCommandPaletteOpen(true)}
                title={`Search commands and tracks (${cmdKLabel})`}
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Search…</span>
                <kbd className="pointer-events-none select-none rounded border border-border/60 bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {cmdKLabel}
                </kbd>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground xl:hidden"
                onClick={() => setCommandPaletteOpen(true)}
                title={`Search commands and tracks (${cmdKLabel})`}
                aria-label="Search commands and tracks"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </Button>
              <NotificationCenter />
              <Link to="/new">
                <Button size="sm">
                  <Plus className="h-4 w-4 mr-1.5" aria-hidden="true" />
                  New
                </Button>
              </Link>
            </nav>

            {/* Mobile / Tablet hamburger */}
            <div className="flex lg:hidden items-center gap-2">
              <LocalStatusPill />
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground"
                onClick={() => setCommandPaletteOpen(true)}
                title={`Search commands and tracks (${cmdKLabel})`}
                aria-label="Search commands and tracks"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
              </Button>
              <NotificationCenter />
              <Link to="/new" aria-label="New track">
                <Button size="sm" className="h-8 px-2.5" tabIndex={-1}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
              <Button
                variant="ghost"
                size="sm"
                className="size-8 p-0"
                onClick={() => setMobileMenuOpen((p) => !p)}
                aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-nav-menu"
              >
                {mobileMenuOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </Button>
            </div>
          </div>

          {/* Mobile dropdown menu */}
          {mobileMenuOpen && (
            <div id="mobile-nav-menu" className="lg:hidden border-t bg-background/95 backdrop-blur-sm animate-in slide-in-from-top-2 duration-150 ease-out">
              <nav className="max-w-7xl mx-auto px-4 py-3 flex flex-col gap-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link key={item.to} to={item.to} onClick={() => setMobileMenuOpen(false)}>
                      <Button
                        variant={currentPath.startsWith(item.to) ? "secondary" : "ghost"}
                        size="sm"
                        className="w-full justify-start text-sm"
                      >
                        <Icon className="h-4 w-4 mr-2" />
                        {item.label}
                        {"badge" in item && (
                          <span className="ml-auto text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                            {item.badge}
                          </span>
                        )}
                      </Button>
                    </Link>
                  );
                })}
              </nav>
            </div>
          )}
        </header>
        <main className="max-w-6xl mx-auto px-3 sm:px-6 py-3 sm:py-4 overflow-x-clip w-full">
          <Outlet />
        </main>

        {/* Keyboard shortcuts overlay */}
        <KeyboardShortcutsOverlay
          open={shortcutsOpen}
          onOpenChange={setShortcutsOpen}
        />

        {/* Global Command Palette */}
        <CommandPalette
          open={commandPaletteOpen}
          onOpenChange={setCommandPaletteOpen}
        />
      </div>
    </NotificationProvider>
  );
}

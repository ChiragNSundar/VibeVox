import { createFileRoute, redirect } from "@tanstack/react-router";

// Desktop-first entry: skip the web marketing landing page and open straight into the studio.
export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: "/library" });
  },
  component: () => null,
});

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CommandPalette } from "../CommandPalette";

// Mock tanstack router navigate
const mockNavigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
}));

// Mock local-store
vi.mock("@/lib/local-store", () => ({
  listTracks: vi.fn().mockResolvedValue([
    { id: "track-1", title: "Bangalore Drill", status: "done", updatedAt: 1000 },
    { id: "track-2", title: "Late Night Flow", status: "draft", updatedAt: 2000 },
  ]),
  getJournalEntries: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/chat-store", () => ({
  listNotes: vi.fn().mockResolvedValue([]),
}));

describe("CommandPalette Component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders when open and displays navigation items", async () => {
    const handleOpenChange = vi.fn();
    render(<CommandPalette open={true} onOpenChange={handleOpenChange} />);

    expect(screen.getByPlaceholderText(/Search commands/i)).toBeInTheDocument();
    expect(screen.getByText("Library")).toBeInTheDocument();
    expect(screen.getByText("VibeLyrics")).toBeInTheDocument();
    expect(screen.getByText("Journal")).toBeInTheDocument();
  });

  it("loads and displays recent tracks", async () => {
    render(<CommandPalette open={true} onOpenChange={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText("Late Night Flow")).toBeInTheDocument();
      expect(screen.getByText("Bangalore Drill")).toBeInTheDocument();
    });
  });

  it("navigates on selecting a navigation command", async () => {
    const handleOpenChange = vi.fn();
    render(<CommandPalette open={true} onOpenChange={handleOpenChange} />);

    const libraryItem = screen.getByText("Library");
    fireEvent.click(libraryItem);

    expect(handleOpenChange).toHaveBeenCalledWith(false);
    expect(mockNavigate).toHaveBeenCalledWith({ to: "/library" });
  });

  it("dispatches custom command event on selecting an action", async () => {
    const handleOpenChange = vi.fn();
    const eventSpy = vi.fn();
    window.addEventListener("vibevox:command", eventSpy);

    render(<CommandPalette open={true} onOpenChange={handleOpenChange} />);

    const metronomeAction = screen.getByText("Toggle metronome");
    fireEvent.click(metronomeAction);

    expect(handleOpenChange).toHaveBeenCalledWith(false);
    expect(eventSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("vibevox:command", eventSpy);
  });
});


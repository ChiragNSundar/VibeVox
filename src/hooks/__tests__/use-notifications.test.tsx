import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import React from "react";
import { NotificationProvider, useNotifications } from "../use-notifications";

describe("useNotifications Hook", () => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <NotificationProvider>{children}</NotificationProvider>
  );

  it("starts with empty notifications", () => {
    const { result } = renderHook(() => useNotifications(), { wrapper });
    expect(result.current.notifications).toEqual([]);
    expect(result.current.unreadCount).toBe(0);
  });

  it("adds and tracks notifications from ProgressEvents", () => {
    const { result } = renderHook(() => useNotifications(), { wrapper });

    act(() => {
      result.current.addNotification({
        stage: "cadence",
        message: "Mapping syllables on local model...",
      });
    });

    expect(result.current.notifications).toHaveLength(1);
    expect(result.current.notifications[0].stage).toBe("cadence");
    expect(result.current.notifications[0].message).toBe("Mapping syllables on local model...");
    expect(result.current.unreadCount).toBe(1);

    act(() => {
      result.current.addNotification({
        stage: "critic",
        message: "Critic pass 1...",
        iteration: 1,
        score: 8.5,
      });
    });

    expect(result.current.notifications).toHaveLength(2);
    expect(result.current.notifications[0].score).toBe(8.5);
    expect(result.current.unreadCount).toBe(2);
  });

  it("marks all notifications as read and clears them", () => {
    const { result } = renderHook(() => useNotifications(), { wrapper });

    act(() => {
      result.current.addNotification({ stage: "done", message: "Track generated!" });
    });
    expect(result.current.unreadCount).toBe(1);

    act(() => {
      result.current.markAllAsRead();
    });
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.notifications[0].read).toBe(true);

    act(() => {
      result.current.clearNotifications();
    });
    expect(result.current.notifications).toEqual([]);
  });
});


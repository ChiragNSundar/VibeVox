import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";

if (!globalThis.crypto) {
  // @ts-expect-error polyfill
  globalThis.crypto = {};
}
if (!globalThis.crypto.randomUUID) {
  let i = 0;
  // @ts-expect-error polyfill
  globalThis.crypto.randomUUID = () => `test-uuid-${++i}`;
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom doesn't implement scrollIntoView (used by cmdk on CommandPalette mount).
if (typeof Element !== "undefined" && typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = () => {};
}

// Node 26+ exposes a stub global localStorage that returns undefined unless
// --localstorage-file is provided, shadowing jsdom's Storage implementation.
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    },
  };
}

if (typeof globalThis.localStorage === "undefined" || typeof globalThis.localStorage?.getItem !== "function") {
  const mem = createMemoryStorage();
  Object.defineProperty(globalThis, "localStorage", { value: mem, configurable: true, writable: true });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", { value: mem, configurable: true, writable: true });
  }
}

if (typeof globalThis.sessionStorage === "undefined" || typeof globalThis.sessionStorage?.getItem !== "function") {
  const mem = createMemoryStorage();
  Object.defineProperty(globalThis, "sessionStorage", { value: mem, configurable: true, writable: true });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "sessionStorage", { value: mem, configurable: true, writable: true });
  }
}

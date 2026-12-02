import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* The reset link's secret leaves the address the moment it is read (lib/reset-token.ts). */

function fakeWindow(hash: string) {
  const target = new EventTarget();
  const location = { pathname: "/reset-password", hash };
  const replaceState = vi.fn((_state: unknown, _title: string, url: string) => {
    location.hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
  });
  vi.stubGlobal("window", {
    location,
    history: { replaceState },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  });
  return {
    location,
    replaceState,
    openInSameTab(next: string) {
      location.hash = next;
      target.dispatchEvent(new Event("hashchange"));
    },
  };
}

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reset token", () => {
  it("is taken out of the address as it is read, and kept in memory only", async () => {
    const page = fakeWindow("#the-secret");
    const { heldResetToken, subscribeResetToken } = await import("./reset-token");
    // Nothing has looked at the address yet: the page says it is checking.
    expect(heldResetToken()).toBeUndefined();
    subscribeResetToken(() => {});
    expect(heldResetToken()).toBe("the-secret");
    expect(page.replaceState).toHaveBeenCalledWith(null, "", "/reset-password");
    expect(page.location.hash).toBe("");
  });

  it("is null when the address has none, and gone once forgotten", async () => {
    const page = fakeWindow("");
    const { forgetResetToken, heldResetToken, subscribeResetToken } = await import("./reset-token");
    subscribeResetToken(() => {});
    expect(heldResetToken()).toBeNull();
    page.openInSameTab("#later");
    expect(heldResetToken()).toBe("later");
    forgetResetToken();
    expect(heldResetToken()).toBeNull();
  });

  it("takes a second link opened in the same tab, and tells the page", async () => {
    const page = fakeWindow("#first");
    const { heldResetToken, subscribeResetToken } = await import("./reset-token");
    const changed = vi.fn();
    const stop = subscribeResetToken(changed);
    changed.mockClear();
    page.openInSameTab("#second");
    expect(heldResetToken()).toBe("second");
    expect(changed).toHaveBeenCalledOnce();
    stop();
    page.openInSameTab("#third");
    expect(heldResetToken()).toBe("second");
  });
});

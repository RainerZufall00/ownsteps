import v8 from "node:v8";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { createRateLimit } from "@/lib/rate-limit";

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc") as () => void;

function heapMb() {
  gc();
  return process.memoryUsage().heapUsed / 1024 / 1024;
}

describe("createRateLimit", () => {
  it("counts per key and starts over once the window has passed", () => {
    vi.useFakeTimers();
    const limit = createRateLimit("test-window", { windowMs: 1000, max: 2 });

    expect([limit.allow("a"), limit.allow("a"), limit.allow("a")]).toEqual([true, true, false]);
    expect(limit.blocked("a")).toBe(true);
    expect(limit.allow("b")).toBe(true);

    vi.advanceTimersByTime(1000);
    expect(limit.blocked("a")).toBe(false);
    expect(limit.allow("a")).toBe(true);
  });

  it("gives back a released attempt", () => {
    const limit = createRateLimit("test-release", { windowMs: 60_000, max: 1 });
    limit.allow("a");
    limit.release("a");
    expect(limit.blocked("a")).toBe(false);
  });

  it("tells long keys apart that only differ at the end", () => {
    const limit = createRateLimit("test-long", { windowMs: 60_000, max: 1 });
    const long = "x".repeat(10_000);
    expect(limit.allow(`${long}1`)).toBe(true);
    expect(limit.allow(`${long}2`)).toBe(true);
    expect(limit.allow(`${long}1`)).toBe(false);
  });

  it.each([
    ["long keys", (i: number) => `${i}${"x".repeat(1_000_000)}`],
    // trim() returns a view that keeps the whole original in memory.
    ["short keys cut out of long input", (i: number) => `person${i}@example.com${" ".repeat(1_000_000)}`.trim()],
  ])("doesn't hold on to %s", (name, key) => {
    const limit = createRateLimit(`test-memory-${name}`, { windowMs: 60_000, max: 5 });
    const before = heapMb();
    for (let i = 0; i < 60; i++) limit.allow(key(i));
    expect(heapMb() - before).toBeLessThan(20);
  });

  it("forgets expired keys", () => {
    vi.useFakeTimers();
    const limit = createRateLimit("test-prune", { windowMs: 1000, max: 5 });
    const before = heapMb();
    for (let i = 0; i < 20_000; i++) limit.allow(`key ${i}`);
    const full = heapMb() - before;
    vi.advanceTimersByTime(1000);
    limit.allow("later");
    expect(heapMb() - before).toBeLessThan(full / 2);
  });
});

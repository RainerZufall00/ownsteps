import "server-only";

import { sha256Hex } from "./crypto";
import { ServiceError } from "./errors";

/**
 * In-memory sliding windows. State resets on restart, which is fine for an
 * instance serving a group of friends.
 *
 * Each limiter is registered on `globalThis` by name: Server Actions and
 * route handlers can end up in separate bundles, and the web login and the
 * app's token endpoint must count against the same budget.
 */
type RateLimit = {
  /** Counts an attempt and says whether it's still within the limit. */
  allow(key: string): boolean;
  /** Whether the key is over the limit, without counting anything. */
  blocked(key: string): boolean;
  /** Takes back one attempt that turned out not to count. */
  release(key: string): void;
  reset(): void;
};

const registry = ((globalThis as unknown as { __ownstepsLimits?: Map<string, RateLimit> })
  .__ownstepsLimits ??= new Map<string, RateLimit>());

/** Tests start every case with full budgets. */
export function resetRateLimits() {
  for (const limit of registry.values()) limit.reset();
}

export function createRateLimit(
  name: string,
  options: { windowMs: number; max: number },
): RateLimit {
  const existing = registry.get(name);
  if (existing) return existing;

  // By hash of the key: keys are what strangers send, of any length. Cutting
  // them short isn't enough – a trimmed string can keep the whole input alive.
  const hits = new Map<string, number[]>();
  let lastPrune = 0;

  function recent(entry: string, now: number) {
    return (hits.get(entry) ?? []).filter((t) => now - t < options.windowMs);
  }

  /** Forgets what has expired, once per window. */
  function prune(now: number) {
    if (now - lastPrune < options.windowMs) return;
    lastPrune = now;
    for (const [entry, times] of hits) {
      if (times.every((t) => now - t >= options.windowMs)) hits.delete(entry);
    }
  }

  const limit: RateLimit = {
    allow(key) {
      const now = Date.now();
      prune(now);
      const entry = sha256Hex(key);
      const times = recent(entry, now);
      const allowed = times.length < options.max;
      if (allowed) times.push(now);
      hits.set(entry, times);
      return allowed;
    },
    blocked(key) {
      return recent(sha256Hex(key), Date.now()).length >= options.max;
    },
    release(key) {
      hits.get(sha256Hex(key))?.pop();
    },
    reset() {
      hits.clear();
      lastPrune = 0;
    },
  };
  registry.set(name, limit);
  return limit;
}

/**
 * A password check behind two brakes: every attempt counts against the
 * sender (`attempts`), every wrong one against what's being guessed – an
 * account, a trip (`failures`) – whichever address it comes from. Throws
 * `too_many_attempts` once either is used up; returns whether the password
 * was right.
 *
 * Checking a password is slow on purpose, so an attempt counts as wrong until
 * it proves right. Counted only afterwards, any number of guesses sent at once
 * would get past the limit together.
 */
export async function checkWithBrakes(input: {
  attempts: RateLimit;
  failures: RateLimit;
  clientKey: string;
  subjectKey: string;
  verify: () => Promise<boolean>;
  /** False for attempts that can't hit anything and mustn't use up the budget. */
  countFailure?: boolean;
}) {
  const { attempts, failures, clientKey, subjectKey, countFailure = true } = input;
  if (
    !attempts.allow(clientKey) ||
    !(countFailure ? failures.allow(subjectKey) : !failures.blocked(subjectKey))
  ) {
    throw new ServiceError("too_many_attempts");
  }
  let failed = false;
  try {
    failed = !(await input.verify());
  } finally {
    if (countFailure && !failed) failures.release(subjectKey);
  }
  return !failed;
}

/**
 * How many reverse proxies in front of the server append to
 * `X-Forwarded-For` – the client is the entry they saw, counted from the
 * right. Entries further left come from the client itself and can be
 * anything, so they must never decide which bucket a request counts against.
 */
const TRUSTED_PROXIES = Math.max(
  0,
  Number.parseInt(process.env.TRUSTED_PROXIES ?? "1", 10) || 0,
);

/** The client's address as the trusted reverse proxy reports it. */
export function clientAddress(headers: Headers, trustedProxies = TRUSTED_PROXIES) {
  if (trustedProxies > 0) {
    const chain = (headers.get("x-forwarded-for") ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean);
    const entry = chain[chain.length - trustedProxies];
    if (entry) return entry;
  }
  // Directly exposed (no proxy configured) or the proxy didn't say: one
  // shared bucket – the per-account and per-trip limits still hold.
  return "unknown";
}

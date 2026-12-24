import "server-only";

import { cookies } from "next/headers";
import { cookieOptions } from "./cookies";
import { randomToken } from "./crypto";

const VISITOR_COOKIE = "ownsteps_visitor";
const VISITOR_TTL_S = 60 * 60 * 24 * 365;

/**
 * Visitors of a share link are told apart by a random cookie – no account,
 * no IP address. Null for someone who hasn't got one yet.
 */
export async function currentVisitor() {
  const visitor = (await cookies()).get(VISITOR_COOKIE)?.value;
  return visitor && /^[\w-]{20,64}$/.test(visitor) ? visitor : null;
}

/** The visitor's ID, handed out if needed. Not while rendering a page – cookies can't be set there. */
export async function ensureVisitor() {
  const known = await currentVisitor();
  if (known) return known;
  const visitor = randomToken(18);
  (await cookies()).set(VISITOR_COOKIE, visitor, cookieOptions(VISITOR_TTL_S));
  return visitor;
}

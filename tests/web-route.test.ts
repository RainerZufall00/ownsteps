import { describe, expect, it, vi } from "vitest";
import { createSession, createUser } from "@/lib/auth";
import { safeVideoMime } from "@/lib/images";
import { handleWeb } from "@/lib/web-route";
import { cookieStore } from "./helpers/cookie-jar";

// The request's headers, set per test (setup.ts answers with empty ones).
const request = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("next/headers", () => ({
  cookies: async () => cookieStore,
  headers: async () => request.headers,
}));

async function signedIn() {
  const user = await createUser({ email: "a@example.com", name: "A", password: "long-enough-pw" });
  await createSession(user.id);
}

const ok = () => handleWeb(async () => Response.json({ ok: true }));

describe("handleWeb", () => {
  it("accepts requests from its own origin, typed-in ones and those without the header", async () => {
    await signedIn();
    for (const site of ["same-origin", "none", null]) {
      request.headers = new Headers(site ? { "sec-fetch-site": site } : {});
      expect((await ok()).status).toBe(200);
    }
  });

  it("refuses requests from other sites, neighbouring subdomains included", async () => {
    await signedIn();
    for (const site of ["same-site", "cross-site"]) {
      request.headers = new Headers({ "sec-fetch-site": site });
      expect((await ok()).status).toBe(400);
    }
  });
});

describe("safeVideoMime", () => {
  it("keeps known video types", () => {
    expect(safeVideoMime("video/quicktime")).toBe("video/quicktime");
    expect(safeVideoMime(" Video/WebM ")).toBe("video/webm");
  });

  it("serves anything else as MP4 – no HTML smuggled in via a type list", () => {
    expect(safeVideoMime("video/x, text/html")).toBe("video/mp4");
    expect(safeVideoMime("video/x-evil")).toBe("video/mp4");
    expect(safeVideoMime("")).toBe("video/mp4");
    expect(safeVideoMime(null)).toBe("video/mp4");
  });
});

import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";

function logged(path: string, method = "GET") {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  proxy(new NextRequest(`http://localhost${path}`, { method }));
  const lines = log.mock.calls.map(([line]) => line);
  log.mockRestore();
  return lines;
}

describe("access log", () => {
  it("masks share tokens wherever they're part of the path", () => {
    expect(logged("/s/secret-token")).toEqual(["GET /s/<token>"]);
    expect(logged("/api/share-views/secret-token", "POST")).toEqual(["POST /api/share-views/<token>"]);
  });

  it("leaves other paths readable", () => {
    expect(logged("/trips/3/settings")).toEqual(["GET /trips/3/settings"]);
  });
});

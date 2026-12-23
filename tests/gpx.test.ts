import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseGpx } from "@/lib/gpx";
import { meters, type Point } from "@/lib/route-geometry";

async function parse(xml: string, trimEnds = false) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gpx-")), "a.gpx");
  fs.writeFileSync(file, xml);
  return parseGpx(file, { trimEnds });
}

const trkpt = ([lon, lat]: Point, time?: string) =>
  `<trkpt lat="${lat}" lon="${lon}"><ele>500</ele>${time ? `<time>${time}</time>` : ""}</trkpt>`;
const gpx = (inner: string) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">` +
  `<metadata><time>2001-01-01T00:00:00Z</time></metadata>${inner}</gpx>`;

/** Due north, one point every 100 m or so, with a kink so thinning keeps some. */
const north = Array.from({ length: 50 }, (_, i): Point => [11 + (i % 2) * 0.001, 48 + i * 0.0009]);

describe("GPX", () => {
  it("reads line and times of a track", async () => {
    const { lines, startedAt, endedAt } = await parse(
      gpx(
        `<trk><name>Day &amp; night</name><trkseg>${trkpt([11, 48], "2026-07-01T08:00:00Z")}${trkpt([11.123456789, 48.2])}` +
          `${trkpt([11, 48.4], "2026-07-01T10:00:00+02:00")}${trkpt([11.2, 48.5], "2026-07-01T09:30:00.500Z")}</trkseg></trk>`,
      ),
    );
    expect(lines).toEqual([[[11, 48], [11.12346, 48.2], [11, 48.4], [11.2, 48.5]]]);
    expect(new Date(startedAt!).toISOString()).toBe("2026-07-01T08:00:00.000Z");
    expect(new Date(endedAt!).toISOString()).toBe("2026-07-01T09:30:00.500Z");
  });

  it("reads planned routes and prefixed tags, and ignores waypoints", async () => {
    const { lines, startedAt } = await parse(
      gpx(
        `<wpt lat="1" lon="1"/><rte><rtept lat="48" lon="11"/><rtept lat="49" lon="12"/></rte>` +
          `<g:trk xmlns:g="x"><g:trkseg><g:trkpt lat="50" lon="11"/><g:trkpt lat="50.1" lon="11"/></g:trkseg></g:trk>`,
      ),
    );
    expect(lines).toEqual([[[11, 48], [12, 49]], [[11, 50], [11, 50.1]]]);
    expect(startedAt).toBeNull();
  });

  it("splits where nothing was recorded and skips points without a position", async () => {
    const { lines } = await parse(
      gpx(`<trk><trkseg>${[[11, 48], [0, 0], [11, 48.1], [151, -33], [151, -33.1]].map((p) => trkpt(p as Point)).join("")}<trkpt lat="x" lon="11"/><trkpt/></trkseg></trk>`),
    );
    expect(lines).toEqual([[[11, 48], [11, 48.1]], [[151, -33], [151, -33.1]]]);
  });

  it("cuts off both ends, however long someone stood at the door", async () => {
    const home = Array.from({ length: 30 }, (_, i): Point => [11 + (i % 5) * 0.0005, 48]);
    const { lines } = await parse(gpx(`<trk><trkseg>${[...home, ...north].map((p) => trkpt(p)).join("")}</trkseg></trk>`), true);
    const points = lines.flat();
    expect(points.length).toBeGreaterThan(5);
    for (const point of points) {
      expect(meters(point, home[0])).toBeGreaterThan(499);
      expect(meters(point, north.at(-1)!)).toBeGreaterThan(499);
    }
  });

  it("refuses what holds no way", async () => {
    for (const xml of [
      "",
      "not xml",
      "{}",
      gpx(""),
      gpx(`<trk><trkseg>${trkpt([11, 48])}</trkseg></trk>`),
      gpx(`<trk><trkseg>${trkpt([11, 48])}${trkpt([11, 48.1])}`).replace("</gpx>", ""),
    ]) {
      await expect(parse(xml), xml.slice(0, 40)).rejects.toMatchObject({ code: "track_invalid" });
    }
    // Nothing left once the ends are off.
    const short = gpx(`<trk><trkseg>${trkpt([11, 48])}${trkpt([11, 48.001])}</trkseg></trk>`);
    await expect(parse(short, true)).rejects.toMatchObject({ code: "track_invalid" });
  });

  it("doesn't read other files or blow up on entities", async () => {
    const evil =
      `<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY x SYSTEM "file:///etc/passwd">]>` +
      `<gpx><trk><trkseg><trkpt lat="48" lon="11"><time>&x;</time></trkpt></trkseg></trk></gpx>`;
    await expect(parse(evil)).rejects.toMatchObject({ code: "track_invalid" });
  });
});

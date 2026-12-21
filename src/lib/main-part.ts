type Place = { lat: number; lon: number };

/** Shorter jumps never count: a place this close to home is part of the trip. */
const MIN_JUMP_KM = 200;

/** Great-circle distance. */
function km(a: Place, b: Place) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The part of the route the map opens on: without the way there and back. A
 * photo at the airport at home would otherwise zoom a trip through Australia
 * out to half the world.
 *
 * Steps at the start or the end are left out if they are all further from
 * the rest than the rest is wide, and the rest is most of the trip. As few
 * as possible are left out; far-off places in the middle stay.
 * The apps use the same rule (`MainPart.kt`, `MainPart.swift`). See [E21].
 */
export function mainPart<T extends Place>(steps: T[]): T[] {
  const count = steps.length;
  let part = steps;
  // widths[i]: the greatest distance within `length` steps from step i on.
  let widths = steps.map(() => 0);
  for (let length = 2; length < count; length++) {
    widths = Array.from({ length: count - length + 1 }, (_, i) =>
      Math.max(widths[i], widths[i + 1], km(steps[i], steps[i + length - 1])),
    );
    if (length <= count / 2) continue;
    for (let start = 0; start + length <= count; start++) {
      const end = start + length;
      const far = Math.max(widths[start], MIN_JUMP_KM);
      // Quick to check, and almost never the case.
      if (start > 0 && km(steps[start - 1], steps[start]) <= far) continue;
      if (end < count && km(steps[end - 1], steps[end]) <= far) continue;
      const rest = steps.slice(start, end);
      const left = [...steps.slice(0, start), ...steps.slice(end)];
      if (left.every((a) => rest.every((b) => km(a, b) > far))) part = rest;
    }
  }
  return part;
}

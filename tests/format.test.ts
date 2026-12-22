import { afterEach, describe, expect, it } from "vitest";
import {
  formatDateShort,
  formatTripRange,
  formatWeekday,
  fromDateInput,
  setTimeZone,
  tripDay,
} from "@/lib/format";

// Here `TZ` plays the browser's time zone, `setTimeZone()` names the server's.
const browserZone = process.env.TZ;

function reader(browser: string, server: string) {
  process.env.TZ = browser;
  setTimeZone(server);
}

afterEach(() => {
  if (browserZone === undefined) delete process.env.TZ;
  else process.env.TZ = browserZone;
  setTimeZone(undefined);
});

describe("dates for readers in another time zone", () => {
  // July 1, 23:30 and July 2, 00:30 in Berlin.
  const evening = Date.parse("2026-07-01T21:30:00Z");
  const night = Date.parse("2026-07-01T22:30:00Z");

  it.each(["Europe/Berlin", "Australia/Sydney", "America/New_York"])(
    "shows the server's days in %s",
    (browser) => {
      reader(browser, "Europe/Berlin");
      expect(formatWeekday(evening, "en")).toBe("Wednesday, July 1");
      expect(formatDateShort(night, "en")).toBe("Jul 2, 2026");
      expect(tripDay(evening, night)).toBe(2);
      // The entered start is a day in the server's zone, too.
      expect(fromDateInput("2026-07-01")).toBe(Date.parse("2026-06-30T22:00:00Z"));
      const entered = { startDate: "2026-07-01", endDate: null };
      expect(formatTripRange(entered, evening, evening, "en")).toBe("Jul 1, 2026");
      expect(formatTripRange(entered, evening, night, "en")).toBe("July 1–2, 2026");
    },
  );

  it("falls back to the browser's zone when it doesn't know the server's", () => {
    reader("Europe/Berlin", "Mars/Olympus_Mons");
    expect(formatWeekday(evening, "en")).toBe("Wednesday, July 1");
  });
});

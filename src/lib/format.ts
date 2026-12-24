import { TZDate } from "@date-fns/tz";
import { de, enUS, type Locale as DateLocale } from "date-fns/locale";
import { differenceInCalendarDays, format, isSameDay } from "date-fns";
import type { Locale } from "./i18n/locales";

/**
 * Date patterns per UI language. English the US way ("July 1, 2026"),
 * German with day first ("1. Juli 2026").
 */
const PATTERNS: Record<
  Locale,
  {
    dateLocale: DateLocale;
    short: string;
    weekday: string;
    weekdayYear: string;
    /** Same month: "July 1–20, 2026" / "1.–20. Juli 2026". */
    sameMonth: [string, string];
    /** Same year: "Jul 1 – Aug 3, 2026" / "1. Jul – 3. Aug 2026". */
    sameYear: [string, string];
  }
> = {
  en: {
    dateLocale: enUS,
    short: "MMM d, yyyy",
    weekday: "EEEE, MMMM d",
    weekdayYear: "EEEE, MMMM d, yyyy",
    sameMonth: ["MMMM d", "d, yyyy"],
    sameYear: ["MMM d", "MMM d, yyyy"],
  },
  de: {
    dateLocale: de,
    short: "d. MMM yyyy",
    weekday: "EEEE, d. MMMM",
    weekdayYear: "EEEE, d. MMMM yyyy",
    sameMonth: ["d.", "d. MMMM yyyy"],
    sameYear: ["d. MMM", "d. MMM yyyy"],
  },
};

/** The server's time zone in the browser; unset on the server, where it's the local one. */
let timeZone: string | undefined;

/**
 * Dates are read and shown in the server's time zone ([E12]). A browser has
 * its own – without this, readers abroad see steps on the wrong day.
 */
export function setTimeZone(zone: string | undefined) {
  try {
    timeZone = zone && new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    // Unknown to this browser: its own zone is better than no page.
    timeZone = undefined;
  }
}

function toDate(ms: number): Date {
  return timeZone ? new TZDate(ms, timeZone) : new Date(ms);
}

function formatIn(locale: Locale, date: Date, pattern: string) {
  return format(date, pattern, { locale: PATTERNS[locale].dateLocale });
}

export function formatDateShort(ms: number, locale: Locale) {
  return formatIn(locale, toDate(ms), PATTERNS[locale].short);
}

export function formatWeekday(ms: number, locale: Locale) {
  return formatIn(locale, toDate(ms), PATTERNS[locale].weekday);
}

/** "Saturday, May 9, 2026" – for exports, which outlive the trip's year. */
export function formatWeekdayYear(ms: number, locale: Locale) {
  return formatIn(locale, toDate(ms), PATTERNS[locale].weekdayYear);
}

/** Value for <input type="date"> in the server's time zone. */
export function toDateInput(ms: number) {
  return format(toDate(ms), "yyyy-MM-dd");
}

/**
 * Inverse of `toDateInput`: "2026-07-01" becomes the start of that day in the
 * server's time zone. Deliberately not via `new Date(iso)` – that parses the
 * string as UTC and shifts the date by a day depending on the time zone.
 */
export function fromDateInput(iso: string | null): number | null {
  if (!iso) return null;
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return null;
  const start = timeZone
    ? new TZDate(year, month - 1, day, timeZone)
    : new Date(year, month - 1, day);
  return start.getTime();
}

/**
 * Sets a new date and keeps the original's time of day. The time isn't shown
 * anywhere, but it determines the order of several steps on the same day –
 * it comes from the EXIF data and must not get lost.
 */
export function withDate(originalMs: number, isoDate: string) {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return originalMs;
  const date = toDate(originalMs);
  date.setFullYear(year, month - 1, day);
  return date.getTime();
}

/** Trip day like on Polarsteps: the first step is day 1. */
export function tripDay(startMs: number, stepMs: number) {
  return differenceInCalendarDays(toDate(stepMs), toDate(startMs)) + 1;
}

/** `null` when there's nothing to show yet – the caller says so in words. */
export function formatRange(from: number | null, to: number | null, locale: Locale) {
  if (!from) return null;
  // A start date after the last step is no range (yet), and a single day isn't
  // one from itself to itself.
  if (!to || to < from || isSameDay(toDate(from), toDate(to))) return formatDateShort(from, locale);

  const start = toDate(from);
  const end = toDate(to);
  const patterns = PATTERNS[locale];
  if (start.getFullYear() === end.getFullYear()) {
    if (start.getMonth() === end.getMonth()) {
      const [a, b] = patterns.sameMonth;
      return `${formatIn(locale, start, a)}–${formatIn(locale, end, b)}`;
    }
    const [a, b] = patterns.sameYear;
    return `${formatIn(locale, start, a)} – ${formatIn(locale, end, b)}`;
  }
  return `${formatDateShort(from, locale)} – ${formatDateShort(to, locale)}`;
}

/**
 * A trip's date range for the header. A date set by hand takes precedence over
 * the steps: it describes the trip, while the steps only show how far writing
 * has got. Whoever enters "July 1–20" shouldn't read "July 1–3" just because
 * the rest is still missing.
 */
export function formatTripRange(
  trip: { startDate: string | null; endDate: string | null },
  firstStepAt: number | null,
  lastStepAt: number | null,
  locale: Locale,
) {
  const from = fromDateInput(trip.startDate) ?? firstStepAt;
  const to = fromDateInput(trip.endDate) ?? lastStepAt;
  return formatRange(from, to, locale);
}

/** A video's length as m:ss – over an hour as h:mm:ss. */
export function formatMediaDuration(ms: number) {
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}

/** "1,284 km"; below ten kilometers with one decimal. */
export function formatDistance(meters: number, locale: Locale) {
  const km = meters / 1000;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "kilometer",
    maximumFractionDigits: km < 10 ? 1 : 0,
  }).format(km);
}

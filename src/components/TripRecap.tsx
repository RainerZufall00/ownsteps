import type { Recap } from "@/lib/recap";
import type { TripStats } from "@/lib/trips";
import { formatDistance, formatTripRange } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { fill, plural } from "@/lib/i18n/text";
import BackLink from "./BackLink";
import { MediaBaseProvider } from "./media-context";
import PhotoImg from "./PhotoImg";
import { TRAVEL_MODE_EMOJI, type ViewPhoto, type ViewStep, type ViewTrip } from "@/lib/view-types";

/** "NO" → 🇳🇴 */
function flag(code: string) {
  return String.fromCodePoint(...[...code].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));
}

/** A trip in numbers ([E26]) – the same page for authors and behind the share link. */
export default async function TripRecap({
  trip,
  recap,
  steps,
  stats,
  cover,
  mediaBase,
  backHref,
}: {
  trip: ViewTrip;
  recap: Recap;
  steps: ViewStep[];
  stats: TripStats;
  cover: ViewPhoto | null;
  mediaBase: string;
  backHref: string;
}) {
  const { locale, t } = await getI18n();
  const { distance, farthest, longestLeg, favourite } = recap;
  const countryNames = new Intl.DisplayNames(locale, { type: "region", fallback: "code" });
  const km = (meters: number) => formatDistance(meters, locale);
  const nameOf = (stepId: number) => {
    const index = steps.findIndex((step) => step.id === stepId);
    return steps[index]?.placeName ?? fill(t.timeline.marker, { number: index + 1 });
  };
  const favouriteStep = favourite && steps.find((step) => step.id === favourite.stepId);
  const tiles = [
    { value: recap.days ?? 0, label: t.recap.days },
    { value: recap.countries.length, label: t.recap.countries },
    { value: recap.places, label: t.recap.places },
    { value: recap.photos, label: t.recap.photos },
    { value: recap.videos, label: t.recap.videos },
  ].filter((tile) => tile.value > 0);
  const modes = distance.byMode.some((entry) => entry.by !== null) ? distance.byMode : [];
  const card = "rounded-3xl bg-surface p-5 shadow-card";
  const heading = "text-[13px] font-semibold text-ink-soft";

  return (
    <MediaBaseProvider value={mediaBase}>
      <main className="mx-auto w-full max-w-2xl px-4 pb-12 pt-5">
        <BackLink href={backHref} className="mb-4">
          {trip.title}
        </BackLink>

        <header className="relative overflow-hidden rounded-3xl bg-ink text-white shadow-card">
          {cover && (
            <>
              <PhotoImg photo={cover} variant="large" priority className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/25" />
            </>
          )}
          <div className={`relative flex flex-col justify-end p-6 ${cover ? "min-h-80" : "bg-black/60"}`}>
            <p className="text-sm font-medium text-white/85">{t.recap.title}</p>
            <h1 className="text-[28px] font-bold leading-tight tracking-tight">{trip.title}</h1>
            <p className="mt-1 text-[15px] text-white/85">
              {formatTripRange(trip, stats.firstStepAt, stats.lastStepAt, locale)}
            </p>
            {distance.meters > 0 && (
              <p className="mt-5 text-lg text-white/85">
                <span className="mr-2 whitespace-nowrap text-5xl font-bold tracking-tight text-white">{km(distance.meters)}</span>
                {t.recap.distance}
              </p>
            )}
          </div>
        </header>
        {distance.estimated && (
          <p className="mt-2 px-2 text-[13px] text-ink-soft">{t.recap.estimated}</p>
        )}

        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
          {tiles.map(({ value, label }) => (
            <div key={label.other} className={`${card} flex flex-col-reverse`}>
              <dt className="text-sm text-ink-soft">{value === 1 ? label.one : label.other}</dt>
              <dd className="text-3xl font-bold tracking-tight">{value.toLocaleString(locale)}</dd>
            </div>
          ))}
        </dl>

        {recap.countries.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {recap.countries.map((code) => (
              <li key={code} className="rounded-full bg-surface px-3.5 py-1.5 text-sm shadow-card">
                <span aria-hidden="true">{flag(code)}</span> {countryNames.of(code)}
              </li>
            ))}
          </ul>
        )}

        {modes.length > 0 && (
          <section className={`${card} mt-3`}>
            <h2 className={heading}>{t.recap.byMode}</h2>
            <ul className="mt-3 space-y-3">
              {modes.map(({ by, meters }) => (
                <li key={by ?? ""}>
                  <div className="flex justify-between gap-3 text-[15px]">
                    <span>
                      {by && <span aria-hidden="true">{TRAVEL_MODE_EMOJI[by]} </span>}
                      {by === null ? t.recap.unknownMode : by === "track" ? t.recap.track : t.travelModes[by]}
                    </span>
                    <span className="tabular-nums text-ink-soft">{km(meters)}</span>
                  </div>
                  <div className="mt-1.5 h-1.5" aria-hidden="true">
                    <div
                      className="h-full min-w-1 rounded-r-[4px] bg-accent"
                      style={{ width: `${(meters / modes[0].meters) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {(farthest || longestLeg) && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {farthest && (
              <section className={card}>
                <h2 className={heading}>{t.recap.farthest}</h2>
                <p className="mt-1.5 text-lg font-semibold leading-snug">{nameOf(farthest.stepId)}</p>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {fill(t.recap.asTheCrowFlies, { distance: km(farthest.meters) })}
                </p>
              </section>
            )}
            {longestLeg && (
              <section className={card}>
                <h2 className={heading}>{t.recap.longestLeg}</h2>
                <p className="mt-1.5 text-lg font-semibold leading-snug">
                  {nameOf(longestLeg.fromStepId)} → {nameOf(longestLeg.stepId)}
                </p>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {fill(t.recap.asTheCrowFlies, { distance: km(longestLeg.meters) })}
                </p>
              </section>
            )}
          </div>
        )}

        {favourite && favouriteStep && (
          <section className="mt-3 overflow-hidden rounded-3xl bg-surface shadow-card">
            {favouriteStep.photos[0] && (
              <PhotoImg photo={favouriteStep.photos[0]} className="max-h-96 w-full object-cover" />
            )}
            <div className="p-5">
              <h2 className={heading}>{t.recap.favourite}</h2>
              <p className="mt-1.5 text-lg font-semibold leading-snug">{nameOf(favourite.stepId)}</p>
              <p className="mt-0.5 text-sm text-ink-soft">{plural(t.recap.reactions, favourite.reactions)}</p>
            </div>
          </section>
        )}
      </main>
    </MediaBaseProvider>
  );
}

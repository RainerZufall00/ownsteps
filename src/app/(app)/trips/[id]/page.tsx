import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import BackLink from "@/components/BackLink";
import { PlusIcon } from "@/components/icons";
import TripHeading from "@/components/TripHeading";
import TripView from "@/components/TripView";
import { getCurrentUser } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { getMapStyle } from "@/lib/map";
import { getReactions, userReactor } from "@/lib/reactions";
import { getRoute } from "@/lib/route";
import { getSteps, getTrip, summarizeSteps } from "@/lib/trips";
import { toViewStep, toViewTrip } from "@/lib/view-types";
import { countStepViews } from "@/lib/views";
import { startStepAction } from "../../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: PageProps<"/trips/[id]">): Promise<Metadata> {
  const { id } = await params;
  // Resolved apart from the page and the layout, so it checks as well.
  const trip = (await getCurrentUser()) ? await getTrip(Number(id)) : null;
  const { t } = await getI18n();
  return { title: trip?.title ?? t.trip.fallbackTitle };
}

export default async function TripPage({ params }: PageProps<"/trips/[id]">) {
  // The layout's check doesn't cover every request to this page.
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { id } = await params;
  const tripId = Number(id);
  if (!Number.isInteger(tripId)) notFound();

  const trip = await getTrip(tripId);
  if (!trip) notFound();

  const steps = await getSteps(tripId);
  const { t } = await getI18n();
  const views = await countStepViews(steps.map((step) => step.id));
  const reactions = trip.showReactions
    ? await getReactions(tripId, userReactor(user.id), { withPeople: true })
    : null;

  const header = (
    <header className="mb-5">
      <BackLink href="/" className="mb-4">
        {t.common.allTrips}
      </BackLink>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <TripHeading trip={trip} stats={summarizeSteps(trip, steps)} showPhotoCount />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {steps.length > 1 && (
            <Link href={`/trips/${trip.id}/recap`} className="btn btn-secondary px-4 py-2.5 text-sm">
              {t.recap.open}
            </Link>
          )}
          <Link
            href={`/trips/${trip.id}/settings`}
            className="btn btn-secondary px-4 py-2.5 text-sm"
          >
            {trip.shareEnabled ? t.trip.shared : t.trip.share}
          </Link>
          <form action={startStepAction} className="hidden sm:block">
            <input type="hidden" name="tripId" value={trip.id} />
            <button type="submit" className="btn btn-primary px-4 py-2.5 text-sm">
              {t.trip.addStep}
            </button>
          </form>
        </div>
      </div>
    </header>
  );

  // The "+" at the top of the map on phones and tablets, beside "about".
  const newStep = (
    <form action={startStepAction}>
      <input type="hidden" name="tripId" value={trip.id} />
      <button
        type="submit"
        aria-label={t.trip.addStep}
        className="grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-ink shadow-float transition active:scale-95"
      >
        <PlusIcon />
      </button>
    </form>
  );

  return (
    <TripView
      trip={toViewTrip(trip)}
      steps={steps.map(toViewStep)}
      mapStyle={getMapStyle()}
      route={await getRoute(trip)}
      editable
      // A private trip that never had readers would only say "0 views".
      viewCounts={trip.shareEnabled || views.size > 0 ? Object.fromEntries(views) : undefined}
      reactions={reactions ? Object.fromEntries(reactions) : undefined}
      accountName={user?.name}
      header={header}
      mobileActions={newStep}
    />
  );
}

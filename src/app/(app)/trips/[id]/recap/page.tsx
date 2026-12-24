import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import TripRecap from "@/components/TripRecap";
import { getCurrentUser } from "@/lib/auth";
import { getI18n } from "@/lib/i18n/server";
import { getRecap } from "@/lib/recap";
import { getCoverPhoto, getTrip, summarizeSteps } from "@/lib/trips";
import { toViewPhoto, toViewStep, toViewTrip } from "@/lib/view-types";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.recap.title };
}

export default async function RecapPage({ params }: PageProps<"/trips/[id]/recap">) {
  // The layout's check doesn't cover every request to this page.
  if (!(await getCurrentUser())) redirect("/login");
  const tripId = Number((await params).id);
  const trip = Number.isInteger(tripId) ? await getTrip(tripId) : null;
  if (!trip) notFound();

  const { recap, steps } = await getRecap(trip);
  const cover = await getCoverPhoto(trip, steps);
  return (
    <TripRecap
      trip={toViewTrip(trip)}
      recap={recap}
      steps={steps.map(toViewStep)}
      stats={summarizeSteps(trip, steps)}
      cover={cover && toViewPhoto(cover)}
      mediaBase="/api/photos"
      backHref={`/trips/${trip.id}`}
    />
  );
}

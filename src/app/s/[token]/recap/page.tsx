import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import TripRecap from "@/components/TripRecap";
import { getI18n } from "@/lib/i18n/server";
import { getRecap } from "@/lib/recap";
import { getTripByShareToken, resolveTripAccess } from "@/lib/share";
import { getCoverPhoto, summarizeSteps } from "@/lib/trips";
import { toViewPhoto, toViewStep, toViewTrip } from "@/lib/view-types";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  // Like the trip itself: in no index. No title here, it may be locked.
  return { title: t.recap.title, robots: { index: false, follow: false } };
}

export default async function SharedRecapPage({ params }: PageProps<"/s/[token]/recap">) {
  const { token } = await params;
  const trip = await getTripByShareToken(token);
  if (!trip) notFound();
  const access = await resolveTripAccess(trip, token);
  if (access.kind === "denied") notFound();
  // The trip's page asks for the password.
  if (access.kind === "locked") redirect(`/s/${token}`);

  const { recap, steps } = await getRecap(trip);
  const cover = await getCoverPhoto(trip, steps);
  return (
    <TripRecap
      trip={toViewTrip(trip)}
      recap={recap}
      steps={steps.map(toViewStep)}
      stats={summarizeSteps(trip, steps)}
      cover={cover && toViewPhoto(cover)}
      mediaBase={`/api/share-media/${token}`}
      backHref={`/s/${token}`}
    />
  );
}

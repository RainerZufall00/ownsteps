import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { toDateInput } from "@/lib/format";
import { getI18n } from "@/lib/i18n/server";
import { getMapStyle } from "@/lib/map";
import { getLegs } from "@/lib/route";
import { getStep, getTrip } from "@/lib/trips";
import { toViewPhoto } from "@/lib/view-types";
import StepEditor from "./StepEditor";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t.stepEditor.title };
}

export default async function StepEditorPage({
  params,
}: PageProps<"/trips/[id]/steps/[stepId]">) {
  // The layout's check doesn't cover every request to this page.
  if (!(await getCurrentUser())) redirect("/login");
  const { id, stepId } = await params;
  const tripId = Number(id);
  const step = await getStep(Number(stepId));

  // The step must really belong to this trip.
  if (!step || step.tripId !== tripId) notFound();
  const trip = await getTrip(tripId);
  if (!trip) notFound();

  return (
    <StepEditor
      mapStyle={getMapStyle()}
      legs={trip.showRoute ? await getLegs(step.id) : null}
      step={{
        id: step.id,
        tripId: step.tripId,
        body: step.body,
        lat: step.lat,
        lon: step.lon,
        placeName: step.placeName,
        // Formatted here: the browser may be in another time zone ([E12]).
        occurredDate: toDateInput(step.occurredAt),
        published: step.published,
        photos: step.photos.map(toViewPhoto),
      }}
    />
  );
}

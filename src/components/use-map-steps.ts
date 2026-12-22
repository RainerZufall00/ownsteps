"use client";

import { useMemo } from "react";
import type { ViewStep } from "@/lib/view-types";
import type { MapStep } from "./MapCanvas";

/** The steps with a place – the only ones a map can show – and their markers. */
export function useMapSteps(steps: ViewStep[]) {
  return useMemo(() => {
    const located = steps.filter((step) => step.lat !== null && step.lon !== null);
    const mapSteps = located.map<MapStep>((step) => ({
      id: step.id,
      label: step.placeName ?? "",
      lat: step.lat as number,
      lon: step.lon as number,
      coverPhotoId: step.photos[0]?.id ?? null,
    }));
    return { located, mapSteps };
  }, [steps]);
}

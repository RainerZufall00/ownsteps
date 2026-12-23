"use client";

import {
  GeolocateControl,
  LngLatBounds,
  MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import type { FeatureCollection } from "geojson";
import { useEffect, useRef } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { useI18n } from "@/lib/i18n/client";
import { fill } from "@/lib/i18n/text";
import { mainPart } from "@/lib/main-part";
import type { ViewRoute } from "@/lib/view-types";
import { useMediaBase } from "./media-context";

// MapLibre would look for its worker next to its own bundled chunk, where none
// exists. `new URL(…, import.meta.url)` makes the bundler copy the worker into
// _next/static/media and hand back its address. See [E9].
setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

export type MapStep = {
  id: number;
  /** The marker's accessible name, e.g. the place; empty for "Step {number}". */
  label: string;
  lat: number;
  lon: number;
  coverPhotoId: number | null;
};

type Props = {
  steps: MapStep[];
  /** The proxy's style URL or – without a MapTiler key – a ready-made style object. */
  mapStyle: string | StyleSpecification;
  /** The real way ([E22]); without it, straight lines join the steps. */
  route?: ViewRoute;
  activeStepId?: number | null;
  onSelect?: (stepId: number) => void;
  /** In the editor: tapping the map sets the step's place. */
  onMapClick?: (lat: number, lon: number) => void;
  className?: string;
  /**
   * Whether the map should follow the content. In the timeline yes – the view
   * moves along with the steps there. In the editor only the first time:
   * someone searching for a place doesn't want to be reset on every click.
   */
  autoFit?: boolean;
  /**
   * Fly to a specific spot – e.g. after a place search hit. Triggered via
   * `key`, so the same spot can be targeted again.
   */
  focusPoint?: { lat: number; lon: number; key: number } | null;
  /**
   * Room taken by what floats over the map (the step cards on phones), so
   * the route and the active step are framed in what stays visible.
   */
  padding?: { top: number; bottom: number; left: number; right: number };
  /** Changing it frames the route again ("show the whole trip"). */
  fitKey?: number;
  /** Frames every step, not only the trip's main part ([E21]). */
  wholeRoute?: boolean;
  /** Zoom and location buttons; phones pinch and have their own buttons there. */
  controls?: boolean;
};

const FIT_PADDING = { top: 60, bottom: 60, left: 40, right: 40 };

function routeBounds(steps: MapStep[]) {
  return steps.reduce(
    (acc, s) => acc.extend([s.lon, s.lat]),
    new LngLatBounds([steps[0].lon, steps[0].lat], [steps[0].lon, steps[0].lat]),
  );
}

const NO_ROUTE: ViewRoute = { lines: [], roads: false };

function routeGeoJson(steps: MapStep[], route: ViewRoute): FeatureCollection {
  const straight = { style: "solid", points: steps.map((s) => [s.lon, s.lat]) };
  const lines = route.lines.length > 0 ? route.lines : steps.length > 1 ? [straight] : [];
  return {
    type: "FeatureCollection",
    features: lines.map(({ style, points }) => ({
      type: "Feature",
      properties: { style },
      geometry: { type: "LineString", coordinates: points },
    })),
  };
}

/** What the routing service asks for: a credit and a way to report wrong roads. */
const ROUTING_CREDIT =
  '<a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noreferrer">Routing: OSRM / FOSSGIS</a> ' +
  '<a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Fix the map</a>';

function buildMarker(
  step: MapStep,
  index: number,
  mediaBase: string,
  /** "Step {number}" in the UI language, for markers without a label. */
  numberedLabel: string,
  onSelect?: (id: number) => void,
) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "ownsteps-marker";
  el.setAttribute("aria-label", step.label || fill(numberedLabel, { number: index + 1 }));
  el.dataset.stepId = String(step.id);

  if (step.coverPhotoId) {
    const img = document.createElement("img");
    img.src = `${mediaBase}/${step.coverPhotoId}/thumb`;
    img.alt = "";
    img.loading = "lazy";
    el.appendChild(img);
  } else {
    const span = document.createElement("span");
    span.textContent = String(index + 1);
    el.appendChild(span);
  }

  if (onSelect) {
    el.addEventListener("click", (event) => {
      event.stopPropagation();
      onSelect(step.id);
    });
  } else {
    el.style.cursor = "default";
  }

  return el;
}

export default function TripMap({
  steps,
  mapStyle,
  route = NO_ROUTE,
  activeStepId,
  onSelect,
  onMapClick,
  className,
  autoFit = true,
  focusPoint = null,
  padding,
  fitKey = 0,
  wholeRoute = false,
  controls = true,
}: Props) {
  const mediaBase = useMediaBase();
  const mediaBaseRef = useRef(mediaBase);
  mediaBaseRef.current = mediaBase;
  const { t } = useI18n();
  const markerLabelRef = useRef(t.timeline.marker);
  markerLabelRef.current = t.timeline.marker;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Map<number, Marker>>(new Map());
  // Remembers which points the view was last fitted to.
  const lastFitRef = useRef<string | null>(null);
  // MapLibre callbacks should always reach the current handler.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;
  const framedSteps = () => (wholeRoute ? steps : mainPart(steps));

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: mapStyle,
      center: steps.length > 0 ? [steps[0].lon, steps[0].lat] : [10, 48],
      zoom: steps.length > 0 ? 6 : 2,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    if (padding) map.setPadding(padding);

    if (controls) {
      map.addControl(new NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new GeolocateControl({ trackUserLocation: false }), "top-right");
    }

    map.on("click", (event) => {
      onMapClickRef.current?.(event.lngLat.lat, event.lngLat.lng);
    });

    // Errors loading the style or tiles would otherwise be swallowed silently.
    map.on("error", (event) => {
      console.error("[map]", event.error?.message ?? event.error);
    });

    // On phones the container toggles between visible and hidden – without
    // resize() the map would keep its old size.
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
      // A new map (React's dev double mount, a remount) must be framed again.
      lastFitRef.current = null;
    };
    // Build the map once; data is maintained in the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update markers and route when the steps change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Markers are plain DOM elements and need no loaded style – so they show
    // up even when the tiles don't get through.
    const seen = new Set<number>();
    steps.forEach((step, index) => {
      seen.add(step.id);
      // Rebuilt when its photo, name or number changed; otherwise only moved.
      const look = [step.coverPhotoId, step.label, index].join("|");
      const existing = markersRef.current.get(step.id);
      if (existing?.getElement().dataset.look === look) {
        existing.setLngLat([step.lon, step.lat]);
        return;
      }
      existing?.remove();
      const marker = new Marker({
        element: buildMarker(
          step,
          index,
          mediaBaseRef.current,
          markerLabelRef.current,
          (id) => onSelectRef.current?.(id),
        ),
        anchor: "bottom",
      })
        .setLngLat([step.lon, step.lat])
        .addTo(map);
      marker.getElement().dataset.look = look;
      markersRef.current.set(step.id, marker);
    });

    for (const [id, marker] of markersRef.current) {
      if (!seen.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }

    // Only move the camera when the points really changed – otherwise the view
    // jumps back on every keystroke in the form.
    const signature = steps.map((s) => `${s.id}@${s.lat},${s.lon}`).join("|");
    const mayFollow = autoFit || lastFitRef.current === null;

    if (steps.length > 0 && mayFollow && signature !== lastFitRef.current) {
      lastFitRef.current = signature;
      if (steps.length === 1) {
        map.jumpTo({ center: [steps[0].lon, steps[0].lat], zoom: 9 });
      } else {
        map.fitBounds(routeBounds(framedSteps()), { padding: FIT_PADDING, maxZoom: 11, duration: 0 });
      }
    }

    // The route line is a style layer and can only be added once the style is ready.
    const syncRoute = () => {
      if (!map.isStyleLoaded()) return;
      const source = map.getSource("route") as GeoJSONSource | undefined;
      const data = routeGeoJson(steps, route);
      const attribution = route.roads ? ROUTING_CREDIT : "";
      if (source) {
        source.attribution = attribution;
        source.setData(data);
        return;
      }
      map.addSource("route", { type: "geojson", data, attribution });
      // Two lines on top of each other: a dark casing carries the white route
      // even over bright terrain without needing a signal color.
      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#000000",
          "line-opacity": 0.35,
          "line-width": 7,
          "line-blur": 1,
        },
      });
      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        filter: ["!=", ["get", "style"], "dashed"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": 3.5,
        },
      });
      // Flights, trains and ships: the direction is known, not the way.
      map.addLayer({
        id: "route-dashed",
        type: "line",
        source: "route",
        filter: ["==", ["get", "style"], "dashed"],
        layout: { "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": 3.5,
          "line-dasharray": [2, 1.5],
        },
      });
    };

    syncRoute();
    // Depending on how far the style was when rendering, one event or the
    // other fires – so syncRoute may run several times.
    map.on("load", syncRoute);
    map.on("styledata", syncRoute);
    return () => {
      map.off("load", syncRoute);
      map.off("styledata", syncRoute);
    };
    // The active marker is marked by the effect below, which runs after this one.
  }, [steps, route]);

  // Fly to a spot on request (place search in the editor).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint) return;
    map.easeTo({
      center: [focusPoint.lon, focusPoint.lat],
      zoom: Math.max(map.getZoom(), 11),
      duration: 700,
    });
    // Only the counter decides, otherwise every render would fly again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPoint?.key]);

  // What floats over the map can change size (rotation, a taller card row).
  useEffect(() => {
    if (padding) mapRef.current?.setPadding(padding);
  }, [padding?.top, padding?.bottom, padding?.left, padding?.right]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back to the route on request.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fitKey === 0 || steps.length === 0) return;
    if (steps.length === 1) {
      map.easeTo({ center: [steps[0].lon, steps[0].lat], zoom: 9, duration: 800 });
    } else {
      map.fitBounds(routeBounds(framedSteps()), { padding: FIT_PADDING, maxZoom: 11, duration: 800 });
    }
    // Only the counter decides; new steps are framed by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Highlight the active step and ease towards it.
  useEffect(() => {
    for (const [id, marker] of markersRef.current) {
      marker.getElement().dataset.active = String(id === activeStepId);
    }
    const map = mapRef.current;
    const active = steps.find((s) => s.id === activeStepId);
    if (map && active) {
      map.easeTo({
        center: [active.lon, active.lat],
        duration: 600,
        zoom: Math.max(map.getZoom(), 7),
      });
    }
  }, [activeStepId, steps]);

  return <div ref={containerRef} className={className} />;
}

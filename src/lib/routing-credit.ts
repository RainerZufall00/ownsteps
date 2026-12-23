import type { Dictionary } from "@/lib/i18n/en";

/**
 * What FOSSGIS's terms ask for where a road from its routing service shows:
 * who made it, OpenStreetMap's credit with the licence, and a way to report
 * mistakes ([E22]). Spelled out even where the map below credits
 * OpenStreetMap too – it needn't come from there. HTML.
 */
export function routingCredit(t: Dictionary) {
  const link = (href: string, text: string) => `<a href="${href}" target="_blank" rel="noreferrer">${text}</a>`;
  return (
    `${link("https://routing.openstreetmap.de/about.html", "Routing: OSRM / FOSSGIS")} · ` +
    `${link("https://www.openstreetmap.org/copyright", t.routingCredit.contributors)} ` +
    `(${link("https://opendatacommons.org/licenses/odbl/", "ODbL")}) · ` +
    link("https://www.openstreetmap.org/fixthemap", t.routingCredit.fixTheMap)
  );
}

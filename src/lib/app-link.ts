/**
 * Links into the iOS app. Universal Links would need every self-hosted
 * domain baked into the app, so the app registers the custom scheme
 * `ownsteps://` instead ([D18]). Deliberately without `server-only`.
 */
const APP_SCHEME = "ownsteps";

/** The iOS app in the App Store – the same one for every server. */
export const APP_STORE_ID = "6822720757";

/** Opens the app and lets it follow the trip behind a share link. */
export function appJoinLink(shareUrl: string) {
  return `${APP_SCHEME}://join?url=${encodeURIComponent(shareUrl)}`;
}

# Changelog

All notable changes to OwnSteps. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/): a new major version means you
have to do something when updating – read its notes first.

Server and apps share one history; entries say which part they concern
where it isn't obvious.

## [Unreleased]

## [1.2.4] – 2026-12-29

### Changed

- Android: the app icon now shows the OwnSteps logo, like on iOS and the web.

## [1.2.3] – 2026-12-28

### Security

- Server: updated Next.js (16.5.3), which fixes several vulnerabilities. One
  of them concerned OwnSteps directly: every HEAD request for a photo left its
  file open on the server. Repeated often enough, that could have brought the
  server down; a share link was enough to do it. No data was exposed this
  way. Update with `docker compose pull && docker compose up -d`.
- Server: a newer build of the Docker base image (Node 22, Debian 13).

### Changed

- Server: updated MapLibre (6.23.1). Android: updated MapLibre (13.8.1) and
  other libraries.

## [1.2.2] – 2026-12-26

### Added

- Web: on phones and tablets a shared trip shows an "Open app" button right over
  the map, and also where the trip asks for its password. It used to be hidden in
  the sheet about the trip. Without the app it leads to the App Store, on Android
  to the APK of the latest release.

### Changed

- `APP_STORE_ID` is gone: every server offers the apps without it. Remove the
  line from your `.env` if you like; it no longer does anything.

### Fixed

- iOS: a new step says so when the picked photos came without their location,
  and what helps. Before, the place just stayed empty.
- iOS: a photo's position now counts even if no place name is found for it – the
  step shows the coordinates instead of "Add a place" – and the photo library's
  position is used for photos whose own GPS data has no coordinates.

## [1.2.1] – 2026-12-25

### Added

- Apps: photos can be sorted while writing a new step or adding some to one, not
  only when editing it.
- API: `batch` and `batchIndex` for a media upload.

### Fixed

- Photos sent from the apps keep their order. They used to end up as they
  arrived, so a small photo could overtake a large one. This needs both the
  server and the app in the new version.
- Web and apps: choosing another place on the map, or your location, also takes
  over its name. The old name used to stay – on the web always, in the apps when
  it had been typed. For a name of your own, type it after choosing the place.

## [1.2.0] – 2026-12-25

### Added

- Web and apps: react to a step with ❤️ 👍 😂 or 😮 – one tap, no name needed, also
  through the share link. Everyone sees the numbers, authors also who it was.
  Reactions are on for every trip; switch them off in the trip's settings.
- Web and apps: drag a step's photos into the order you like when editing it.
  The first one is the preview on the card and the map.
- Web and apps: a large video whose upload broke off goes on where it stopped
  instead of starting over. The apps do that by themselves; in the browser
  after a short dropout too, or when you pick the same file again within a week.
- Web and apps: a recap for every trip – distance, days, countries and places, how
  far each means of travel went, the farthest point, the longest leap and the
  step with the most reactions. Readers find it behind the share link too.
- API: `GET /api/v1/trips/{id}/reactions` and
  `PUT`/`DELETE /api/v1/steps/{id}/reaction` (feature `reactions`),
  `PUT /api/v1/steps/{id}/photo-order` (feature `photo-order`),
  `GET /api/v1/uploads/{id}` and `PUT /api/v1/uploads/{id}/{part}` (feature
  `upload-parts`), `GET /api/v1/trips/{id}/recap` (feature `recap`).

### Changed

- Server and apps now share one version number, starting at 1.2.0; until now
  the server was at 0.8, the iOS app at 1.1 and the Android app always said 1.0.0.
  There's nothing to do when updating – unless you pinned the image to `0` or
  `0.8`: those tags stay where they are, so change the pin to `1` or `latest`.

## [0.8.4] – 2026-12-24

### Security

- Server: the brakes on sign-in attempts no longer keep what was typed in as
  the email address. Sending very long ones over and over could fill the
  server's memory, above all without a reverse proxy in front.

## [0.8.3] – 2026-12-24

### Fixed

- Web: a failed upload's message in the step editor can be closed; it used to
  stay until the next upload or a reload.
- Server: HEIC photos straight from an iPhone or other camera can be uploaded
  on the web. They were on the list of formats, but always failed after the
  upload, because the image library can't decode them. Place, time and colors
  are kept. A 48-megapixel photo briefly takes about 700 MB of memory.
- Server: the temporary file of an upload that broke off could stay in the
  data directory until the next restart.
- Apps: failed uploads for a step deleted in the meantime are cleared away.
  They kept the "failed" notice up with nothing left to retry or remove.

## [0.8.2] – 2026-12-24

**Update your server soon:** this version closes a hole through which private
trips could be read without signing in.

### Security

- Server: the overview, settings, trip and step editor pages no longer send
  their content to visitors who aren't signed in. They were redirected to the
  sign-in page, but the answer already contained trips, step texts, and the
  names and email addresses of all accounts. All versions up to 0.8.1 are
  affected. Photo files, passwords and share links were not exposed this way.
- Server: an uploaded image has to start like one of the accepted formats
  before it is processed. Before, only the type named by the sender counted,
  so mislabelled GIF and SVG files got through.

### Fixed

- Android: a link from another app or web page no longer cancels a sign-in
  through OIDC that is still in progress.

## [0.8.1] – 2026-12-23

### Added

- Apps: when editing a step, its place can be picked on the map. Before, only
  the name could be changed; the marker stayed where it was.

### Changed

- The credit for roads from the routing service is one small line at the
  bottom of the map. In the apps a tap on it shows the links.

### Fixed

- iOS: after choosing a search result while picking a place, the button to
  confirm is there right away. Before, the search had to be closed first.

## [0.8.0] – 2026-12-23

### Added

- The real way on the map, web and both apps (#68). Switched on per trip in its
  settings, off by default; it then also shows through the share link and in
  the offline album.
  - Import GPX files from a tracking app. Only the line is kept, by default
    without the first and last 500 m. OwnSteps itself records nothing.
  - Say how you got to a step: by car, bike and on foot the line follows the
    road, train, ship and plane are drawn dashed. Add the places where you
    changed, for example by car to the airport and then by plane.
- Server: the roads come from the routing service of the OpenStreetMap
  association FOSSGIS, which gets the coordinates of the two places.
  `ROUTING=off` switches that off; so does `GEOCODING=off`.
- API: `GET /trips/{id}/route`, `POST /trips/{id}/tracks`,
  `DELETE /tracks/{id}`, `PUT /steps/{id}/legs`, `showRoute` when changing a
  trip and `legs` when creating a step.

### Changed

- Server: updated Next.js (16.5.1) and MapLibre (6.22.0). Android and iOS:
  updated libraries.

### Fixed

- Web: when saving a step fails, what you wrote stays in the form.

## [0.7.7] – 2026-12-22

### Security

- Server: map tiles are no longer cached on disk without a limit. With a
  MapTiler key anyone who could reach the server was able to fill its disk;
  the cache now lives in memory, capped at 50 MB.
- Server: the token of a share link no longer appears in the log when readers'
  browsers report which steps they saw.
- Server: password attempts sent at the same time all count. Before, more of
  them than allowed could slip past the limit together.

### Added

- Web on phones and tablets, and both apps: the map opens on the main part of
  the trip. A photo at the airport at home no longer zooms a trip through
  Australia out to half the world. "Show the whole trip" shows every step;
  tapped again, it goes back.

### Changed

- Server: drafts with text are never deleted anymore. Empty ones from the
  apps are kept for 90 days instead of 7, so photos still waiting on a phone
  aren't refused after a week offline.
- Web: accounts signed in through OIDC show their initial instead of the
  provider's picture, which the browser had to block.
- API: an upload with more files than allowed is refused instead of keeping
  only the first 20.

### Fixed

- Web: a step keeps the date of its photos. The editor showed today and saved
  that; saving in another time zone could also move a step by a day.
- Web: days are shown in the server's time zone everywhere, like in the apps.
  Readers in another part of the world saw some steps on the wrong day.
- Web: correcting the name while writing a comment no longer closes the form
  and loses the text.
- Web: a place name typed or a pin moved while the place is still being looked
  up is no longer overwritten.
- Web: map markers in the editor show a photo as soon as it's uploaded.
- Web: trips of one day, or with a start date after their last step, show a
  single date instead of a range like "July 10–5".
- Server: deleting the step with the cover photo no longer leaves the trip
  without a cover. Trips already affected are repaired at the next start.
- Server: signing in through OIDC works again after the address there changed
  to one another account already has.
- Server: a step sent twice at the same time is answered with the first one
  instead of an error, and a cut-off share link opened in the app as an
  unknown one.
- Server: a step that moves to another place loses the country of the old one.
- Android: steps are sent again by themselves after a server outage, without
  opening the app, and new photos no longer wait up to an hour behind an
  upload that failed before.
- Apps: with several servers, one that's down or signed out no longer holds up
  what's waiting for the others.
- Android: the offline album is saved under its proper file name.

## [0.7.6] – 2026-12-12

### Security

- Server: a video's type is no longer taken from the upload as it is. Only
  known video types are stored and served, everything else is delivered as
  MP4, so a crafted upload can't be rendered as a web page on your domain.
- Server: uploads, deleting media and starting exports from the web
  interface only accept requests from OwnSteps itself (`Sec-Fetch-Site`), not
  from other services on the same domain. The apps aren't affected.
- Server: the Docker image includes Debian's fixes for glibc and OpenSSL
  published after 0.7.5. Update with `docker compose pull && docker compose
  up -d`.

### Added

- Android: every release on GitHub carries the signed app as `OwnSteps.apk`,
  linked from the README. Later releases install over it as updates.

### Changed

- Updated dependencies.

## [0.7.5] – 2026-11-25

### Security

- Server: rebuilt Docker image with Debian's fix for the zstd compression
  library (libzstd1 1.5.7+dfsg-1+deb13u1), published after 0.7.4 was built.
  Update with `docker compose pull && docker compose up -d`.

### Changed

- Android: updated build dependencies (kotlinx-serialization 1.13, AGP 9.5.2
  and KSP). No new app version needed.

## [0.7.4] – 2026-11-21

### Security

- Server: the Docker image installs Debian's security updates while it is
  built, without waiting for the base image to catch up. Among them is the
  fix for a heap overflow in zlib (CVE-2026-85091). Update with
  `docker compose pull && docker compose up -d`.

### Added

- Apps: the first screen points everyone who wants to write trips of their
  own to the project on GitHub, to host OwnSteps themselves.

### Changed

- Server: the Docker image is based on Debian 13 (trixie) instead of
  Debian 12 (bookworm), whose regular security support has ended. It no
  longer contains npm, corepack and yarn, which the server never used. The
  base image is pinned, so Dependabot proposes every new build of it with
  security fixes. CI now starts each image and scans it for known
  vulnerabilities, and new builds of the base image merge by themselves once
  that passes. Nothing to do when updating.
- iOS: a tapped notification or news entry opens the step's page, for a
  comment with the comments over it. Before, it was meant to move the cards
  to the step, which didn't work: the trip opened at its newest step.

### Fixed

- iOS: tapping a notification while the app was closed could crash it once
  the trip list had loaded behind the opened trip.

## [0.7.3] – 2026-11-13

### Changed

- Server: updated dependencies – Next.js 16.4.5, jose 6.2.15 and Tailwind CSS
  4.3.4. Nothing to do when updating.
- Apps: updated build dependencies (GRDB 7.12 and the Swift OpenAPI packages
  on iOS, AGP 9.5.1 and KSP on Android). No new app version needed.

## [0.7.2] – 2026-11-02

### Fixed

- iOS: deleting a comment no longer crashes the app.

## [0.7.1] – 2026-11-02

### Added

- Comments can be answered directly, on the web and in both apps. Answers show
  under their comment, one level deep.
- A small green walker marks comments written by the people on the trip.

### Fixed

- Web: signed in, comments go under the account's name without asking for it.
- Web: in the story, a tap no longer changes the photo while pinched in, and
  the steps stop at their ends instead of bouncing into the black behind them.
- iOS: changing the photo never carries a zoom along.

## [0.7.0] – 2026-11-01

### Added

- iOS: privacy manifests for the app and the Share Extension, and an Xcode
  Cloud script (`ios/ci_scripts/`) – ready for the App Store.
- iOS: ready for iPhone Duo. An open trip keeps its layout when the phone
  opens or closes, so a story or a step being written stays; the story view
  and the map handle uneven safe areas; the sidebar sits next to the trip
  whenever there's room.
- `scripts/seed-demo.mjs` fills an instance with three demo trips, for the
  App Review demo instance and the screenshots.
- Privacy policy and support page under `docs/`, served by GitHub Pages;
  App Store texts and a release checklist in `docs/app-store/`.
- Authors can change their display name in the settings on the web and in
  both apps (`PATCH /api/v1/me`). It also applies to comments they already
  wrote.

### Changed

- OIDC sign-ins no longer overwrite an account's name: the provider only
  suggests it for a new account.
- iOS: writing a step works like a page in a journal, with photos, place and
  date in a bar above the keyboard, and a draft is never lost by accident.
- iOS: steps zoom open from their card. Touching and holding offers the usual
  actions: trips and steps can be edited or shared from there, photos saved,
  copied or sent on.
- iOS: pinching zooms a photo right in the story, with place and text in view.
  The separate full-screen viewer is gone.
- iOS: when a picked photo has no location of its own, the app asks for photo
  access once to read it from the library.

## [0.6.1] – 2026-11-01

### Added

- Every version tag now also creates a GitHub release with its changelog
  section.

### Changed

- Server: updated dependencies – Next.js 16.4.2, React 19.3.1, MapLibre GL
  6.16, jose, Drizzle ORM and Zod – and a fresh base image. Nothing to do
  when updating.

## [0.6.0] – 2026-10-13

### Added

- Apps: a bell above the trips lists what's new – comments from others on
  your trips, new steps in trips you follow – with the unread ones marked.
  A tap opens the trip at that step. It catches what notifications miss:
  those only come when the system allows a background run, and a trip
  opened in the app no longer swallows its news. The apps also check for
  news on every return and on pull to refresh.
- API: comments carry `isOwn` – whether the caller wrote them, by account
  or reader device. The server now remembers who wrote a comment
  (database migration 0007; runs by itself on start).

### Fixed

- Authors are told about every comment but their own, even when a reader
  picks the author's name; before, the apps went by the name alone.
- Android: tapping through a step's photos no longer hangs briefly – a
  double tap zoomed and held every single tap back. Zoom by spreading two
  fingers, like on iOS. The next photo is loaded ahead.

## [0.5.0] – 2026-10-10

### Added

- Upload status in the apps: a small capsule at the top shows what's on its
  way, on every screen – sending, "Uploading 2/5" with progress, processing
  on the server, no connection, failed – and briefly "Uploaded". A tap opens
  the trip.

### Changed

- Web on phones and tablets: the trip looks like it does in the apps. The map
  fills the screen, the steps are cards side by side below it (newest in
  front) with the day bar above them, and a tapped card opens the step as a
  story – swipe up and down between steps, sideways between photos, videos
  play muted until tapped. Comments and a step's whole text open in sheets
  from the bottom, the trip's details behind the "i". The browser's back
  button closes the story, and links to a step (`#step-123`) open it. This
  applies to the share link and to the authors' trip page below 1280 px;
  the desktop keeps the timeline beside the map, and the "Timeline / Map"
  toggle is gone.
- Apps: videos play like stories instead of in the system player. They start
  by themselves, muted and looping, while they're the page in view, and stop
  when paged away or in the background; a tap switches the sound, a thin bar
  shows the position, and a small button opens the full player for
  scrubbing. The poster shows until the first frame, muted videos don't
  interrupt music, and with video autoplay (iOS) or animations (Android)
  switched off a play button waits instead.

### Fixed

- A shared trip added to the home screen opened the authors' sign-in
  instead of the trip. Each share link now has its own web app manifest
  that starts at the link; the icon is called OwnSteps (the instance's
  `SITE_NAME`). Behind a password the home-screen app asks for it once.
- Web, step stories on phones: the shade behind the buttons stopped above
  the home indicator and left a lighter strip at the bottom.
- iOS: tapping a notification crashed the app instead of opening the step.
- Android: tall photos and videos in a step no longer overflow their room –
  photos could be cropped, and videos covered the day and place at the top.

### Security

- The warning about a missing `PUBLIC_URL` now also says that the address
  otherwise comes from headers a client can set. `.env.example` and the
  README explain that Docker publishes ports past ufw, and when to bind to
  `127.0.0.1` instead.
- source-map-js 1.2.2 (GHSA-68fv-2mgg-jv7q). Only used at build time.

## [0.4.0] – 2026-10-09

### Added

- Android app (`android/`): native Kotlin and Jetpack Compose with Material 3,
  Android 10 and newer, English and German. Same features as the iOS app –
  several servers, OIDC or password sign-in, following trips as a reader,
  map with step cards and stories, writing steps offline with an upload queue,
  sharing photos from other apps, photo suggestions, readers and invitations,
  notifications, album export and Immich. Needs Google Play Services.

### Changed

- The map runs on maplibre-gl 6 (was 5). Its worker is now a file served
  from `_next/static/media` instead of a `blob:` URL, so the CSP no longer
  allows `blob:` workers. Browsers need WebGL 2.

### Security

- maplibre-gl 6 fixes GHSA-jrc7-96c5-q579 (attribution HTML sanitizer
  bypass), which OwnSteps had only mitigated so far.

## [0.3.0] – 2026-10-08

### Added

- Map and place names without a MapTiler key: the map comes from
  OpenFreeMap (`MAP_STYLE=liberty`, `bright` or `positron`), place search
  and names from OpenStreetMap (Photon, Nominatim). Before, the map was a
  plain OpenStreetMap layer and steps got no place names. With a key,
  nothing changes. `GEOCODING=off` keeps every lookup on your server.

### Changed

- The settings in `.env` are checked at startup. A wrong value – a typo in
  true/false, half an OIDC setup, a password sign-in switched off without
  OIDC, a public address with a path – stops OwnSteps with a message that
  names the setting; leftovers from the template are warned about.
  Switches accept true/false, yes/no and 1/0.

## [0.2.0] – 2026-10-08

### Added

- Keep a trip: download it as an offline album – a ZIP with one page, all
  photos and videos, texts, captions, comments and a map of the route,
  that opens in any browser without a server. In the trip settings, on the
  web and in the app.
- Send a trip to Immich as an album. Each photo's description holds its
  caption, the day and place, and the day's text on its first photo.
  Connect Immich in the settings, on the web or in the app (address and API
  key). Needs migration
  `0006_immich`, applied on startup.

### Changed

- App: the step cards over the map are solid instead of see-through glass,
  so they stand out from the map.
- App: a step opens as a story, like a WhatsApp status – all photos equal
  and full screen, swiped or tapped through, captions per photo, the text
  at the bottom. The next entry comes from below, like reels. Long texts
  end in "… more" and open in a reading sheet; steps without photos become a text
  story. Pinch to zoom. Days change only by swiping up and down; photos
  swipe like in the Photos app.
- App: a blue day bar above the step cards shows how far into the trip the
  step in view is; drag it to scrub through the days.

## [0.1.1] – 2026-10-07

### Added

- App: delete a trip – after typing its name, like on the web
  (`DELETE /api/v1/trips/{id}`).
- App: a caption for every photo and video when writing a step (`caption`
  with the upload).
- App: choose where a step goes on the map – from a photo (preselected),
  your current location, or a place picked on the map. Photos from
  different places are offered as a choice; videos bring their recording
  location.

### Fixed

- App: iOS killed the app while photos were uploading (watchdog
  `0x8BADF00D`). Upload progress arrived hundreds of times a second and
  flooded the main thread with view updates; it's now passed on once per
  percent. Converting photos to JPEG no longer runs on the main thread
  either, which froze the composer for a second or two per photo.
  The trip also reloaded after every single finished photo, rebuilding map
  and cards each time, and a new step's card vanished and came back when it
  reached the server; now one reload follows a burst of uploads and the
  card keeps its place.

### Changed

- A step written in the app takes the position chosen there instead of the
  first photo that happens to arrive; the server names positions that come
  without a name.

## [0.1.0] – 2026-10-06

The first public version.

### Server and web

- Trips with steps: photos and videos, text, place and date. Place and time
  come from the photos' EXIF data; without GPS the place can be searched or
  set on the map.
- Timeline (newest step on top) and map with the route, side by side on wide
  screens; fullscreen viewer with zoom, swiping and captions.
- Several authors work on all trips together; no permission system by
  design.
- Sharing through a secret link, optionally with a password. Readers comment
  without an account. Locked links reveal nothing about the trip.
- Authors see on every step how many readers have seen it, each counted
  once.
- Sign-in with password or OIDC (e.g. Pocket ID); password sign-in can be
  switched off.
- English and German user interface, following the browser or a switch.
- Brakes against password guessing, a nonce-based Content Security Policy,
  photos only served through access-checked routes.
- REST API under `/api/v1` with an OpenAPI description, device tokens for
  authors, reader tokens per trip, a change feed and idempotent uploads.
- One container with SQLite and the photos on disk; schema changes migrate
  on startup. Images for amd64 and arm64 on the GitHub Container Registry.

### iOS app

- Native SwiftUI app for iOS 26: sign in to several servers, by password or
  OIDC.
- Trips on a map with the steps as cards side by side and the trip at a
  glance above the map; each step on its own page, swiping sideways to the
  next.
- Write steps offline; photos and videos upload in the background, also
  after the app was closed. HEIC becomes JPEG, videos are reduced to 1080p
  unless switched off.
- Share Extension for photos from other apps, suggestions of library photos
  that are missing from a trip, share links and QR codes.
- Follow trips as a reader through an invitation link, with notifications
  about new steps; authors hear about new comments.

[Unreleased]: https://github.com/RainerZufall00/ownsteps/compare/v1.2.4...HEAD
[1.2.4]: https://github.com/RainerZufall00/ownsteps/compare/v1.2.3...v1.2.4
[1.2.3]: https://github.com/RainerZufall00/ownsteps/compare/v1.2.2...v1.2.3
[1.2.2]: https://github.com/RainerZufall00/ownsteps/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/RainerZufall00/ownsteps/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.8.4...v1.2.0
[0.8.4]: https://github.com/RainerZufall00/ownsteps/compare/v0.8.3...v0.8.4
[0.8.3]: https://github.com/RainerZufall00/ownsteps/compare/v0.8.2...v0.8.3
[0.8.2]: https://github.com/RainerZufall00/ownsteps/compare/v0.8.1...v0.8.2
[0.8.1]: https://github.com/RainerZufall00/ownsteps/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.7...v0.8.0
[0.7.7]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.6...v0.7.7
[0.7.6]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.5...v0.7.6
[0.7.5]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.4...v0.7.5
[0.7.4]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.3...v0.7.4
[0.7.3]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/RainerZufall00/ownsteps/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.6.0...v0.7.0
[0.6.1]: https://github.com/RainerZufall00/ownsteps/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/RainerZufall00/ownsteps/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/RainerZufall00/ownsteps/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/RainerZufall00/ownsteps/releases/tag/v0.1.0

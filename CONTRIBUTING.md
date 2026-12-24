# Contributing

Thanks for wanting to help with OwnSteps! Bug reports, ideas and pull
requests are all welcome.

## Before you start

- **Bugs:** open an issue with what you did, what you expected and what
  happened – plus the version and, for the web UI, the browser.
- **Security problems** go through [SECURITY.md](SECURITY.md), not an issue.
- **Larger changes:** open an issue first and describe the idea. OwnSteps
  deliberately leaves things out (permissions, multiple tenants, a central
  push service …); [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains why,
  and [docs/ROADMAP.md](docs/ROADMAP.md) shows what's planned.

## Server and web

You need Node.js 22.

```bash
npm install
cp .env.example .env
npm run dev        # http://localhost:2555
npm test           # Vitest against a throwaway SQLite database
npm run build      # what the Docker image runs
```

Without `DATA_DIR`, database and photos go into the `./data` folder. To try
your own Docker image, build it with `docker build -t ownsteps .` and put
`image: ownsteps` into `docker-compose.yml`. `node scripts/seed-demo.mjs` fills
an empty instance with three demo trips.

**Tech:** Next.js 16 (App Router) · SQLite via Drizzle · sharp for the image
sizes · exifr for GPS and capture time · MapLibre GL for the map · Tailwind
CSS v4 · SwiftUI and Jetpack Compose for the apps.

The ground rules are in [AGENTS.md](AGENTS.md) – written for coding agents,
but they apply to everyone. The ones that trip people up most:

- **Migrations are append-only.** A change in `src/db/schema.ts` always means
  a new entry at the end of `MIGRATIONS` in `src/db/index.ts`; never edit an
  existing one.
- **Writes to trips, steps, photos and comments go through the data-access
  functions**, so the app's change feed sees them.
- **Route handlers check access themselves** – nothing above `src/app/api/`
  does it for them. New `/api/v1` routes also go into
  `src/lib/api/openapi.ts`; afterwards run `npm run openapi:export` so the iOS
  client is generated from the same description (a test checks both) and the
  Android contract test checks against it.
- **No text inline in components.** Every visible string goes into both
  `src/lib/i18n/en.ts` and `de.ts`.
- **Limits live in `src/lib/limits.ts`** and nowhere else.

## iOS app

See [ios/README.md](ios/README.md) for building. You need Xcode 26. Logic
that can be tested belongs in the `OwnStepsKit` package
(`cd ios/Packages/OwnStepsKit && swift test`); new strings go into the String
Catalogs with an English and a German entry.

## Android app

See [android/README.md](android/README.md) for building. Logic that can be
tested stays free of Android classes and gets a JVM test
(`./gradlew :app:testDebugUnitTest`); `./gradlew :app:lintDebug` stays clean.
New strings go into `res/values/strings.xml` and `res/values-de/strings.xml`.

## Pull requests

- One topic per pull request, with tests for what changed where it's
  testable.
- `npm test` and `npm run build` pass; for the app, it builds and the package
  tests pass.
- Code, comments, docs and commit messages in English. Commit messages say
  what changed in the imperative ("Count step views for authors").
- If a change alters a decision documented in `docs/ARCHITECTURE.md`, update
  it there – the reasoning matters as much as the code.
- User-visible changes get a line in [CHANGELOG.md](CHANGELOG.md) under
  *Unreleased*.

## Releases

Server, Android and iOS share one version ([D32](docs/ROADMAP.md)). A release
raises it in `package.json`, `package-lock.json` and `MARKETING_VERSION` in
`ios/Config/Base.xcconfig`, then runs `npm run openapi:export`; a test fails if
one is forgotten. Android reads `package.json` itself. The iOS app only gets a
build when something changed in it, so its versions may skip numbers.

A new release is a version tag: `git tag v1.2.3 && git push --tags` builds the
image for both architectures, publishes it to the GitHub Container Registry
and creates the GitHub release from that version's section in `CHANGELOG.md`
(`.github/workflows/docker.yml`) – so the section has to exist before tagging.
Without the right to push tags, start that workflow by hand on `main` with the
version (`gh workflow run docker.yml -f version=1.2.3`); it creates the tag
along with the release.

## License

The server and web UI are licensed under the
[GNU AGPL v3](LICENSE), the apps (everything under `ios/` and `android/`) under the
[Mozilla Public License 2.0](ios/LICENSE). By contributing you agree that
your contribution is licensed under the license of the part it changes.
There's no contributor license agreement.

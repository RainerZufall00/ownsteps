import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import packageJson from "../package.json";
import packageLock from "../package-lock.json";

const read = (file: string) => fs.readFileSync(path.resolve(import.meta.dirname, "..", file), "utf8");

// The API description's version is compared in api.test.ts; Android reads
// package.json itself.
it("shares one version between server and iOS app", () => {
  expect(packageLock.version).toBe(packageJson.version);
  expect(packageLock.packages[""].version).toBe(packageJson.version);
  expect(read("ios/Config/Base.xcconfig")).toContain(`\nMARKETING_VERSION = ${packageJson.version}\n`);
  // A value in the project would win over the xcconfig.
  expect(read("ios/OwnSteps.xcodeproj/project.pbxproj")).not.toContain("MARKETING_VERSION");
});

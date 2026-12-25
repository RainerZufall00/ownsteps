"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { APP_DOWNLOADS } from "@/lib/app-link";
import { useI18n } from "@/lib/i18n/client";

function platform(): keyof typeof APP_DOWNLOADS | null {
  const { userAgent, maxTouchPoints } = navigator;
  if (userAgent.includes("Android")) return "android";
  // An iPad calls itself a Mac, but one with a touch screen.
  const iPad = userAgent.includes("Macintosh") && maxTouchPoints > 1;
  return iPad || /iPhone|iPad|iPod/.test(userAgent) ? "ios" : null;
}

/** The app there is for this device, if any. */
function useAppPlatform() {
  return useSyncExternalStore(() => () => {}, platform, () => null);
}

const STYLES = {
  /** Among the round buttons over the map. */
  bar: "grid h-12 place-items-center whitespace-nowrap rounded-full bg-accent px-4 text-[15px] font-semibold text-accent-ink shadow-card",
  /** In the page's header, next to the language. */
  header: "rounded-full bg-accent-soft px-3 py-1 text-[13px] font-semibold text-accent",
  /** Below the password of a protected trip. */
  form: "mt-4 block text-center text-[15px] font-semibold text-accent",
};

/**
 * Hands a shared trip to the app ([D18]). A page can't tell whether the app
 * is installed: when nothing happens after a tap, the button leads to the
 * App Store or the APK instead.
 */
export default function OpenInApp({
  href,
  place,
}: {
  /** From `appJoinLink()`. */
  href: string;
  place: keyof typeof STYLES;
}) {
  const { t } = useI18n();
  const device = useAppPlatform();
  const [missing, setMissing] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    // The app came to the front, so it's there.
    const onChange = () => {
      if (document.visibilityState !== "hidden") return;
      window.clearTimeout(timer.current);
      setMissing(false);
    };
    document.addEventListener("visibilitychange", onChange);
    return () => {
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, []);

  // Elsewhere only the header offers it, and not on large screens.
  if (!device && place !== "header") return null;

  return (
    <a
      href={missing && device ? APP_DOWNLOADS[device] : href}
      onClick={() => {
        if (missing || !device) return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setMissing(true), 2500);
      }}
      className={`${STYLES[place]} ${device ? "" : "xl:hidden"}`}
    >
      {missing ? t.common.getApp : place === "bar" ? t.common.openApp : t.common.openInApp}
    </a>
  );
}

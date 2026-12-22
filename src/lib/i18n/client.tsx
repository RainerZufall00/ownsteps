"use client";

import { createContext, useContext, type ReactNode } from "react";
import { setTimeZone } from "@/lib/format";
import type { Dictionary } from "./en";
import type { Locale } from "./locales";

type I18n = { locale: Locale; t: Dictionary };

const I18nContext = createContext<I18n | null>(null);

/** Set once in the root layout with the request's language and the server's time zone. */
export function I18nProvider({
  locale,
  dictionary,
  timeZone,
  children,
}: {
  locale: Locale;
  dictionary: Dictionary;
  timeZone: string;
  children: ReactNode;
}) {
  // Before anything below formats a date. The same for every visitor, so it
  // needs no context – `format.ts` stays plain functions.
  setTimeZone(timeZone);
  return (
    <I18nContext.Provider value={{ locale, t: dictionary }}>{children}</I18nContext.Provider>
  );
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n() outside of I18nProvider");
  return value;
}

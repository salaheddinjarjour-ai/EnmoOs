"use client";

import type { AppLanguage } from "@enmo/shared";
import { useEffect } from "react";
import { api } from "@/lib/api";
import { currentLocale } from "./index";
import {
  chosenHere,
  followOnce,
  forgetChosenHere,
  rememberLanguage,
  switchLanguage,
} from "./language";

/*
 * Signed in, the account's language is the one: a person who chose Arabic on their phone gets it on
 * their laptop. Except when they just chose one on the sign-in page, which is then what they want
 * from now on, and what the account is told.
 */
export function AccountLanguage({ language }: { language: AppLanguage | null }) {
  useEffect(() => {
    const here = currentLocale();
    if (language === here) {
      forgetChosenHere();
      rememberLanguage(here);
      return;
    }
    if (language === null || chosenHere()) {
      // Nothing to keep for someone who never chose: English is where everyone starts.
      if (language === null && here === "en" && !chosenHere()) return;
      forgetChosenHere();
      void api("/auth/language", { method: "PUT", body: { language: here } }).catch(
        () => undefined,
      );
      return;
    }
    if (followOnce(language)) switchLanguage(language, { byAccount: true });
  }, [language]);
  return null;
}

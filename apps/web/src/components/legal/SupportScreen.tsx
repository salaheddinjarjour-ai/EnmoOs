"use client";

import { rich, t } from "@/i18n";
import Link from "next/link";
import { ContactLink, LegalLayout, LegalList, LegalSection } from "./LegalLayout";

/** /support, public: the App Store's support link. How to get help, sign in and leave. */
export function SupportScreen() {
  const privacy = (text: React.ReactNode) => (
    <Link
      href="/privacy"
      className="font-medium text-paper underline underline-offset-4 hover:text-enmo"
    >
      {text}
    </Link>
  );
  return (
    <LegalLayout title={t("Support")}>
      <p className="text-[15px] leading-relaxed text-steel">
        {t(
          "ENMO OS is the internal system of ENMO, a marketing agency, for its team. It runs on the web at app.enmo.marketing and as the ENMO OS app for iPhone.",
        )}
      </p>

      <LegalSection title={t("Get help")}>
        <p>
          {rich("Write to {email}. We usually answer within one working day.", {
            email: <ContactLink />,
          })}
        </p>
      </LegalSection>

      <LegalSection title={t("Common questions")}>
        <LegalList>
          <li>
            {t(
              "How do I get an account? Ask an admin of your ENMO team for an invite link. ENMO OS has no public sign-up.",
            )}
          </li>
          <li>
            {t(
              "I forgot my password. On the sign-in page, choose Forgot your password? and an admin sends you a link to set a new one.",
            )}
          </li>
          <li>
            {t(
              "How do I delete my account? In ENMO OS, open your account menu and choose Delete my account.",
            )}
          </li>
          <li>
            {t(
              "Which iPhones does the app run on? Any iPhone with iOS 16 or later. The app needs an internet connection.",
            )}
          </li>
          <li>
            {t(
              "Where do saved files go? Saving a file opens the iPhone's share sheet: choose Save to Files, Save Image or another app.",
            )}
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title={t("Privacy")}>
        <p>
          {rich("How ENMO OS handles data is in the <privacy>privacy policy</privacy>.", {
            privacy,
          })}
        </p>
      </LegalSection>
    </LegalLayout>
  );
}

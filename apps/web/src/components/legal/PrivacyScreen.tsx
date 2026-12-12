"use client";

import { rich, t } from "@/i18n";
import { ContactLink, LegalLayout, LegalList, LegalSection } from "./LegalLayout";

/*
 * The privacy policy at /privacy, public: App Store Connect and the iPhone app link to it. It says
 * what the code keeps and where it goes; change it with the code (a new provider, a new field, a
 * new time limit) and move UPDATED to that day.
 */
const UPDATED = "2026-12-11";

export function PrivacyScreen() {
  return (
    <LegalLayout title={t("Privacy policy")} updated={UPDATED}>
      <p className="text-[15px] leading-relaxed text-steel">
        {t(
          "ENMO OS is the internal system of ENMO, a marketing agency. The agency's team uses it to plan, make and publish content for its clients, on the web at app.enmo.marketing and in the ENMO OS app for iPhone. This policy says what ENMO OS keeps, why, who else handles it, and what you can ask us to do with it.",
        )}
      </p>

      <LegalSection title={t("Who it covers")}>
        <p>
          {t(
            "The agency's team, who have an ENMO OS account, and the agency's clients and their contact people, whose details the team keeps for their work. Clients may also open a page the team sends them: a report, a post to review or a contract.",
          )}
        </p>
      </LegalSection>

      <LegalSection title={t("What we keep about the team")}>
        <LegalList>
          <li>
            {t(
              "Your account: name, work email, role, the language you chose and, if you add it, your WhatsApp number. Your password is kept only as a one-way hash that nobody can read back.",
            )}
          </li>
          <li>
            {t(
              "Your sign-ins: when you signed in, and from which internet (IP) address and browser or device, to keep your account safe.",
            )}
          </li>
          <li>
            {t(
              "Your work: briefs, messages, comments, tasks and the files you upload, such as photos, videos, voice notes and documents.",
            )}
          </li>
          <li>
            {t(
              "A record of important actions, such as who changed a user or published a post, with the internet address it came from, kept for security.",
            )}
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title={t("What we keep about clients")}>
        <LegalList>
          <li>
            {t(
              "The client's name, website, logo, brand details and answers to the agency's questions.",
            )}
          </li>
          <li>{t("The contact people on a project: name, phone number and email.")}</li>
          <li>
            {t(
              "The social media accounts a client connects (Facebook, Instagram, TikTok): the account's name and the keys to publish and read results, stored encrypted.",
            )}
          </li>
          <li>
            {t(
              "When a client accepts a contract: the name they typed, the time, their internet (IP) address and the exact text they accepted. When a client reviews a post: the name they gave and their comments.",
            )}
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title={t("What we don't do")}>
        <LegalList>
          <li>
            {t(
              "No advertising, no selling or renting of data, and no tracking across other apps or websites.",
            )}
          </li>
          <li>{t("No analytics or advertising tools in the website or the iPhone app.")}</li>
          <li>
            {t(
              "One cookie only, the one that keeps you signed in. Your device also remembers your language, light or dark mode and a few screen choices.",
            )}
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title={t("Why we use it")}>
        <p>
          {t(
            "To do the agency's work for its clients: write, make, review and publish content, report on results, send contracts, and keep accounts secure. We use the data for nothing else.",
          )}
        </p>
      </LegalSection>

      <LegalSection title={t("Services that handle data for us")}>
        <p>
          {t(
            "These companies handle data only to provide their service to us, under their own privacy and security terms:",
          )}
        </p>
        <LegalList>
          <li>
            {t(
              "Supabase (the database) and Redis Cloud (the queue of background tasks), both in Frankfurt, Germany.",
            )}
          </li>
          <li>{t("Hostinger: the server that runs ENMO OS and stores uploaded files.")}</li>
          <li>
            {t(
              "Anthropic (Claude): an AI service that reads briefs, messages, client details and documents to write and review content.",
            )}
          </li>
          <li>
            {t(
              "Higgsfield: an AI service that makes pictures and videos from the team's prompts and a client's product photos.",
            )}
          </li>
          <li>
            {t(
              "Meta (Facebook and Instagram) and TikTok: when the team publishes a client's post or reads its results.",
            )}
          </li>
          <li>
            {t(
              "A speech-to-text service, when transcription is on: it turns the sound of voice notes and footage into text.",
            )}
          </li>
          <li>
            {t(
              "Cloudflare and Let's Encrypt: the domain names and secure connections, without the content.",
            )}
          </li>
        </LegalList>
      </LegalSection>

      <LegalSection title={t("In the iPhone app")}>
        <p>
          {t(
            "The app asks before it uses the camera, your photos or the microphone, and uses them only to upload what you choose or to save a file you asked to save. You can change this at any time in the iPhone's Settings. The app has no tracking and shares nothing with other apps.",
          )}
        </p>
      </LegalSection>

      <LegalSection title={t("How long we keep it")}>
        <LegalList>
          <li>
            {t(
              "Accounts, clients and their work: for as long as the account or the client relationship lasts, unless deleted earlier.",
            )}
          </li>
          <li>
            {t(
              "Sign-ins end after 30 days without use. Invite links last 7 days, password reset links 60 minutes, and links sent to clients 14 days unless the team sets up to 90.",
            )}
          </li>
          <li>{t("Uploads that never finished are removed after 3 days.")}</li>
          <li>{t("Security records and accepted contracts are kept as a record.")}</li>
        </LegalList>
      </LegalSection>

      <LegalSection title={t("Deleting your account")}>
        <p>
          {t(
            "In ENMO OS, open your account menu and choose Delete my account. Your name, email, phone number and password are erased at once and you are signed out on every device. The work you did stays with the team, under the name Deleted user. This can't be undone.",
          )}
        </p>
        <p>
          {rich(
            "Clients and their contact people can ask us to delete their details by writing to {email}.",
            { email: <ContactLink /> },
          )}
        </p>
      </LegalSection>

      <LegalSection title={t("Your rights")}>
        <p>
          {rich(
            "You can ask us what we keep about you, ask us to correct or delete it, or object to how we use it. Write to {email} and we will answer within 30 days.",
            { email: <ContactLink /> },
          )}
        </p>
      </LegalSection>

      <LegalSection title={t("Security")}>
        <p>
          {t(
            "Every connection is encrypted (HTTPS). Passwords are stored as hashes, social media keys are encrypted, and each person sees only what their role allows.",
          )}
        </p>
      </LegalSection>

      <LegalSection title={t("Children")}>
        <p>{t("ENMO OS is a work tool for adults and isn't meant for children.")}</p>
      </LegalSection>

      <LegalSection title={t("Changes to this policy")}>
        <p>{t("When this policy changes, we update this page and the date at the top.")}</p>
      </LegalSection>

      <LegalSection title={t("Contact")}>
        <p>{rich("ENMO, {email}", { email: <ContactLink /> })}</p>
      </LegalSection>
    </LegalLayout>
  );
}

# ENMO OS for iPhone

A native shell ([Capacitor](https://capacitorjs.com) 9) around the live web app: it opens
https://app.enmo.marketing in a full-screen web view. Every deploy of the web app reaches the phone
at once, with no new App Store build. A new build is needed only when something in this folder
changes (icon, launch screen, permissions, the Swift below).

What the shell adds to the web app (`ios/App/App/EnmoBridgeViewController.swift`):

- The launch screen stays until the web app has drawn its first screen, so it never opens on white.
- Files the web app saves (EnmoLab takes and zips, media plans, logos) open the share sheet: Save to
  Files, Save Image, WhatsApp, AirDrop.
- A swipe from the left edge goes back. Long-pressing a link shows no Safari preview.
- Links to other sites (WhatsApp, Instagram, Meta) open in their app or in Safari.
- Without a connection, `www/index.html` says so in English or Arabic and opens ENMO again once the
  connection is back.

## Run it in the simulator

Needs a Mac with Xcode 26 or later and Node 24 or later (the Capacitor CLI's minimum).

```bash
pnpm install
pnpm --filter @enmo/mobile sync
pnpm --filter @enmo/mobile open
```

In Xcode, pick an iPhone simulator and press Run. `sync` copies `capacitor.config.ts` and `www/`
into the Xcode project; run it again after changing either.

Icon and launch screen are drawn from the brand mark by `node scripts/app-icons.mjs`.

## Release to the App Store

1. **Apple Developer Program**, as an organization (Apple asks for a D-U-N-S number).
2. **Signing:** in Xcode, target App, Signing & Capabilities, pick the team. The bundle ID is
   `marketing.enmo.os`; it can't change after the first upload.
3. **App Store Connect:** a new app with that bundle ID.
4. **Version:** for each upload raise Build (`CURRENT_PROJECT_VERSION`); raise Version
   (`MARKETING_VERSION`, now 1.0) for each release.
5. **Upload:** Product, Archive, then Distribute App to App Store Connect. Builds go to TestFlight
   first.
6. **Store page:** privacy policy URL and support URL (both required), App Privacy answers (name,
   e-mail, phone number, photos and videos, all linked to the user, none used for tracking), 6.9"
   iPhone screenshots, and for App Review a demo account plus a note on what the app is for. Export
   compliance is already answered in the app (`ITSAppUsesNonExemptEncryption`: standard HTTPS
   only).

Already in the project: the 1024 px icon (no transparency), light and dark launch screen, iPhone
only, English and Arabic, permission texts for camera, photos and microphone in both languages, and
a privacy manifest (`PrivacyInfo.xcprivacy`).

### Which way to distribute

ENMO OS is for the team, not the public, so App Review may turn a public listing down. Ways that
fit an internal app:

- **TestFlight:** up to 10,000 people by invite or link, no full review for internal testers.
  Builds expire after 90 days.
- **Unlisted app distribution:** a normal App Store app that only people with the link can find.
  Submit for review with a note saying so, then
  [request unlisted distribution](https://developer.apple.com/support/unlisted-app-distribution/).
- **Public listing:** App Review checks Guideline 4.2 (an app must do more than a website) and,
  since invites create accounts, 5.1.1(v) (an account can be deleted from inside the app).

## Known limits

- Connecting a client's Meta or TikTok account leaves the app for Safari, where the person isn't
  signed in. Connect accounts from a computer.
- Links that open in a new tab (a file's own link, a public share page) open in Safari.

import type { CapacitorConfig } from "@capacitor/cli";

/*
 * ENMO OS for iPhone: a native shell around the live app. The web view opens
 * https://app.enmo.marketing, so every deploy reaches the phone without a new App Store build;
 * only a change to this shell (icon, permissions, plugins) needs one. Links to other sites open
 * in Safari. Without a connection, the page bundled in www/ says so and tries again. What the
 * shell adds natively (launch screen, downloads, swipe back) is in
 * ios/App/App/EnmoBridgeViewController.swift.
 */
const config: CapacitorConfig = {
  // The App Store Connect record is made with this; it can't change after the first upload.
  appId: "marketing.enmo.os",
  appName: "ENMO OS",
  webDir: "www",
  server: {
    url: "https://app.enmo.marketing",
    errorPath: "index.html",
  },
  ios: {
    // The app pads itself for the notch and the home bar (viewport-fit=cover, safe-area insets).
    contentInset: "never",
    // Lets the web app tell it runs in the iPhone app ("EnmoOS-iOS/1").
    appendUserAgent: "EnmoOS-iOS/1",
    // A long press on a link doesn't open Safari's preview, as in any iPhone app.
    allowsLinkPreview: false,
    scheme: "App",
  },
};

export default config;

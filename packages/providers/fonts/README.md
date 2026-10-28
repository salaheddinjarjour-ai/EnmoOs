# Brand fonts for server-side rendering

The static TrueType files sharp draws text with (MockProvider placeholders now, the Adapter's
overlays in Phase 5). sharp renders text through Pango/fontconfig, which needs a real TTF/OTF file
(`sharp({ text: { fontfile } })`); the web app's `@fontsource-variable` woff2 files don't load
there, so these are committed instead.

| File                        | Family (Pango `font`) | Weight | Version | Licence                 |
| --------------------------- | --------------------- | ------ | ------- | ----------------------- |
| `SpaceGrotesk-Bold.ttf`     | `Space Grotesk Bold`  | 700    | 2.000   | `SpaceGrotesk-OFL.txt`  |
| `Inter-SemiBold.ttf`        | `Inter SemiBold`      | 600    | 4.001   | `Inter-OFL.txt`         |
| `JetBrainsMono-Regular.ttf` | `JetBrains Mono`      | 400    | 2.211   | `JetBrainsMono-OFL.txt` |
| `Poppins-SemiBold.ttf`      | `Poppins SemiBold`    | 600    | 4.004   | `Poppins-OFL.txt`       |
| `Tajawal-Bold.ttf`          | `Tajawal Bold`        | 700    | 1.700   | `Tajawal-OFL.txt`       |
| `Tajawal-Black.ttf`         | `Tajawal Black`       | 900    | 1.300   | `Tajawal-OFL.txt`       |

Poppins and Tajawal are ENMO's own brand fonts. Tajawal is the only one with Arabic letters, so
text with Arabic in it is set in Tajawal whatever the brand's fonts (`brandFontForText` in
`@enmo/shared`); reels list it after the brand's face for the same reason. The web app also loads
`Poppins-Medium.ttf` (500) and `Tajawal-Medium.ttf` (500) from here for its own text, and the
talking-head and designed reels set their captions in `Tajawal-Black.ttf` (900). The web app's
Player registers that face from its own public folder (`apps/web/public/fonts/Tajawal-Black.ttf`,
a byte-for-byte copy of the file here with its licence), because Remotion's `loadFont` needs a
URL and Next serves no file from this directory.

All of them are licensed under the SIL Open Font License 1.1; each licence file is the upstream
project's `OFL.txt` (copyright line plus the full licence text). The fonts are unmodified.

## Provenance

The files are Google Fonts' static instances, as redistributed on npm by the
`@expo-google-fonts/*` packages (package licence `MIT AND OFL-1.1`; the fonts themselves are OFL):

| File                        | npm package                               | Path in the package                       | Google Fonts source                     |
| --------------------------- | ----------------------------------------- | ----------------------------------------- | --------------------------------------- |
| `SpaceGrotesk-Bold.ttf`     | `@expo-google-fonts/space-grotesk@0.4.1`  | `700Bold/SpaceGrotesk_700Bold.ttf`        | `fonts.gstatic.com/s/spacegrotesk/v22`  |
| `Inter-SemiBold.ttf`        | `@expo-google-fonts/inter@0.4.2`          | `600SemiBold/Inter_600SemiBold.ttf`       | `fonts.gstatic.com/s/inter/v20`         |
| `JetBrainsMono-Regular.ttf` | `@expo-google-fonts/jetbrains-mono@0.4.1` | `400Regular/JetBrainsMono_400Regular.ttf` | `fonts.gstatic.com/s/jetbrainsmono/v24` |
| `Poppins-Medium.ttf`        | `@expo-google-fonts/poppins@0.4.1`        | `500Medium/Poppins_500Medium.ttf`         | Google Fonts, Poppins                   |
| `Poppins-SemiBold.ttf`      | `@expo-google-fonts/poppins@0.4.1`        | `600SemiBold/Poppins_600SemiBold.ttf`     | Google Fonts, Poppins                   |
| `Tajawal-Medium.ttf`        | `@expo-google-fonts/tajawal@0.4.1`        | `500Medium/Tajawal_500Medium.ttf`         | Google Fonts, Tajawal                   |
| `Tajawal-Bold.ttf`          | `@expo-google-fonts/tajawal@0.4.1`        | `700Bold/Tajawal_700Bold.ttf`             | Google Fonts, Tajawal                   |

`Tajawal-Black.ttf` comes straight from Google Fonts' repository, `google/fonts` at
`ofl/tajawal/Tajawal-Black.ttf`, under the same licence.

The licence files are the same packages' `LICENSE_FONT` files (Space Grotesk's converted from CRLF
to LF line endings). Upstream projects: [Space Grotesk](https://github.com/floriankarsten/space-grotesk),
[Inter](https://github.com/rsms/inter), [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono),
[Poppins](https://github.com/itfoundry/Poppins), [Tajawal](https://fonts.google.com/specimen/Tajawal)
(Boutros International).

SHA-256:

```
8fb63865c6afd083723dc1775548306b7751f20397bebcb79646032c598c81b9  SpaceGrotesk-Bold.ttf
f30e9d2574c3bec5144347ff965f9841c8f06857f0b7383000f8c9489a161841  Inter-SemiBold.ttf
b6b1ff4ddefe36d7f2a6174e1d001cab374e594519ee9049af028d577b64c5f5  JetBrainsMono-Regular.ttf
8d909883de81344e0fbcfef30e931872e92d9aeecdf85b6dcf6e0b28c078e98e  Poppins-Medium.ttf
248c0244b350ec68880996aa6be6d7796274b49992d5fcbbefe251906aa4ea36  Poppins-SemiBold.ttf
645a2a68685c36fb22ab6be730fc14a733111dc02feed6191ee2c20f3f4ea7df  Tajawal-Medium.ttf
ca2c8ca040b6725b6b058c8470fe5bbf5c4c2b77356fe8c38c41716decb206bd  Tajawal-Bold.ttf
da582a579d3200869535dc994d2349608a8582042f8776b3679b157015db287c  Tajawal-Black.ttf
```

## Using them

Resolve paths with `brandFontFile()` from `src/imaging/fonts.ts` (it works from TypeScript source
and from the API's tsup bundle alike), and always pass `fontfile` together with the family in
`font`:

```ts
sharp({
  text: {
    text: '<span foreground="#F5F5F4">Iftar, iced.</span>',
    font: "Space Grotesk Bold 64", // family + style from the table above, then the size
    fontfile: brandFontFile("SPACE_GROTESK"),
    rgba: true,
    dpi: 72,
    width: 960,
    wrap: "word",
  },
});
```

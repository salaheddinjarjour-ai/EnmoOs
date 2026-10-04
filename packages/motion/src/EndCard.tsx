import { brandFontForText } from "@enmo/shared";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { ENMO_EASE, reelSafeArea } from "./constants";
import { brandFontStack, BRAND_FONT_FACES } from "./fonts";
import { estimateTextWidth } from "./layout";
import type { ReelFonts, ReelPalette } from "./props";

/*
 * The closing card: the client's name set the way ENMO sets its own wordmark (upper case in the
 * display face, tight, with the corner notch the O of ENMO carries), on the brand's ground colour
 * in its text colour, the notch and a hairline in its accent. ENMO's green is not a client colour,
 * so it never appears here. The name rises into place and the hairline draws out on ENMO's ease.
 */

const ease = Easing.bezier(...ENMO_EASE);

/** Name sizes on the 1080-wide reel, largest first: the largest that fits in two lines is used. */
const NAME_SIZES = [150, 132, 116, 104, 92, 80, 70, 60, 52, 44] as const;
const NAME_LINE_HEIGHT = 0.98;
const NAME_MAX_LINES = 2;

function progress(frame: number, start: number, length: number): number {
  return interpolate(frame, [start, start + length], [0, 1], {
    easing: ease,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
}

/** The size the name is set at: as large as fits the safe width in at most two lines. */
export function endCardNameSize(name: string, fonts: ReelFonts): number {
  const width = reelSafeArea().width * 0.9;
  const upper = name.toUpperCase();
  const longest = upper.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), "");
  const font = brandFontForText(fonts.display, name);
  const total = estimateTextWidth(upper, font, 1);
  return (
    NAME_SIZES.find(
      (size) =>
        estimateTextWidth(longest, font, size) <= width &&
        Math.ceil((total * size) / width) <= NAME_MAX_LINES,
    ) ?? NAME_SIZES[NAME_SIZES.length - 1]!
  );
}

export function EndCard({
  name,
  palette,
  fonts,
}: {
  name: string;
  palette: ReelPalette;
  fonts: ReelFonts;
}) {
  const frame = useCurrentFrame();
  const safe = reelSafeArea();
  const size = endCardNameSize(name, fonts);
  const font = brandFontForText(fonts.display, name);
  const rise = progress(frame, 4, 18);
  const notch = progress(frame, 10, 14);
  const rule = progress(frame, 12, 20);
  const notchWidth = Math.round(size * 0.3);

  return (
    <AbsoluteFill style={{ backgroundColor: palette.background }}>
      <div
        style={{
          position: "absolute",
          left: safe.left,
          top: safe.top,
          width: safe.width,
          height: safe.height,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: Math.round(size * 0.42),
        }}
      >
        <div style={{ position: "relative", maxWidth: "100%" }}>
          <p
            dir="auto"
            style={{
              margin: 0,
              fontFamily: brandFontStack(font),
              fontWeight: BRAND_FONT_FACES[font].weight,
              fontSize: size,
              lineHeight: NAME_LINE_HEIGHT,
              letterSpacing: "-0.03em",
              textTransform: "uppercase",
              textAlign: "center",
              textWrap: "balance",
              overflowWrap: "anywhere",
              color: palette.text,
              opacity: rise,
              transform: `translateY(${(1 - rise) * 40}px)`,
            }}
          >
            {name}
          </p>
          <svg
            aria-hidden
            viewBox="0 0 25 28"
            width={notchWidth}
            height={Math.round((notchWidth * 28) / 25)}
            style={{
              position: "absolute",
              top: -Math.round(size * 0.2),
              right: -Math.round(size * 0.34),
              opacity: notch,
              transform: `translate(${(1 - notch) * -12}px, ${(1 - notch) * 12}px)`,
            }}
          >
            <path d="M0 0H25V28H17V8H0Z" fill={palette.accent} />
          </svg>
        </div>
        <div
          style={{
            width: Math.round(safe.width * 0.28),
            height: 4,
            backgroundColor: palette.accent,
            transform: `scaleX(${rule})`,
            transformOrigin: "50% 50%",
          }}
        />
      </div>
    </AbsoluteFill>
  );
}

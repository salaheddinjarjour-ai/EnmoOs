// Runs EnmoOS's own contracts and validators on the agent outputs for the ENMO intro reel
// (Manager brief, Copywriter copy), as Claude would have produced them, and scans for the house
// style's stock phrases and em dashes. Usage: tsx check-intro-copy.ts <discovery.csv>
import { readFileSync } from "node:fs";
import {
  Brief,
  BrandContext,
  CopywriterOutput,
  PostContext,
  STOCK_PHRASES,
  answeredDiscovery,
  parseDiscoveryCsv,
  profileFromDiscovery,
} from "@enmo/shared";
import { validateCopy } from "../src/validators/copy";

const answers = parseDiscoveryCsv(readFileSync(process.argv[2]!, "utf8"));
const profile = profileFromDiscovery(answers);
const brand = BrandContext.parse({
  clientId: "enmo",
  name: profile.name ?? "ENMO - إنمو",
  timezone: "UTC",
  brandVoice: profile.brandVoice ?? "",
  bannedWords: [],
  visualStyle: {
    palette: {
      primary: "#51D07D",
      secondary: "#1C1C1C",
      accent: "#51D07D",
      background: "#060606",
      text: "#F5F5F4",
    },
    typography: { display: "TAJAWAL", body: "TAJAWAL" },
    keywords: profile.keywords ?? [],
    imagery: profile.imagery ?? "",
    avoid: profile.avoid ?? [],
  },
  platforms: ["INSTAGRAM", "FACEBOOK"],
  discovery: answeredDiscovery(answers),
});
const brief = Brief.parse({
  clientId: "enmo",
  title: "ENMO intro video (الفيديو التعريفي)",
  objective:
    "Introduce ENMO as a growth partner: content that looks good isn't enough, integration grows the business.",
  productFocus: "ENMO's integrated service: strategy, design, execution, measurement",
  audience: "Founders and marketing leads of growing businesses in the region",
  keyMessages: [
    "Likes and views aren't results",
    "The secret is integration, not trends",
    "ENMO is your partner in business growth",
  ],
  platforms: ["INSTAGRAM", "FACEBOOK"],
  postCount: 1,
  postMix: [{ type: "REEL", count: 1 }],
  window: { start: "2026-10-06", end: "2026-10-06" },
  cadenceNotes: null,
  constraints: [
    "Cut from the client's own footage (C2071.MP4); no generated people",
    "Arabic captions required",
    "30 to 90 seconds",
  ],
  assumptions: ["Levantine Arabic as spoken; captions follow the speaker's words"],
});
const post = PostContext.parse({
  ref: "p1",
  type: "REEL",
  platforms: ["INSTAGRAM", "FACEBOOK"],
  targetDate: "2026-10-06",
  angle: "The trap: chasing likes instead of results; the way out: integration",
  hook: "بتعرف شو أكبر فخ ممكن يقع فيه أي مشروع اليوم؟",
  pillar: "Performance Analytics",
  targetHookSec: 3,
  minHookSec: null,
  instructions: null,
});
const takes: Array<[number, string, string, string]> = [
  [
    2.84,
    "بتعرف شو أكبر فخ ممكن يقع فيه أي مشروع اليوم؟",
    "أكبر فخ",
    "Take 33.3 s, eye contact, open hands",
  ],
  [
    3.12,
    "التركيز على اللايكات والمشاهدات بدل النتائج",
    "التركيز الغلط",
    "Take 108.2 s, push in 12%",
  ],
  [
    5.86,
    "كتير مشاريع بتصرف وقت وجهد على محتوى حلو. وتصاميم بتلفت النظر بس ما بتبيع",
    "كتير مشاريع / تصاميم بتلفت النظر",
    "Take 301.5 s, one continuous take",
  ],
  [
    5.12,
    "الانتشار لحاله ما بيكبّر المشروع، والمشاهدات تلقائياً ما بتتحول لأرباح",
    "الانتشار لحاله / المشاهدات",
    "Take 425.1 s, one continuous take",
  ],
  [
    5.76,
    "المشاريع اللي بتتطور بشكل حقيقي بتعرف إنو السر مش بالترند. السر بالتكامل",
    "المشاريع اللي بتتطور / السر",
    "Take 648.9 s, one continuous take",
  ],
  [
    7.26,
    "لأن النجاح ما بيكون بالصدفة. تواصل معنا وخلّينا نكون شريكك في نمو الأعمال",
    "النجاح مش صدفة / تواصل معنا",
    "Take 811.1 s, then the end card",
  ],
];
let start = 0;
const scenes = takes.map(([durationSec, voiceover, overlayText, visualNote], index) => {
  const scene = {
    index,
    startSec: Math.round(start * 100) / 100,
    durationSec,
    voiceover,
    overlayText,
    visualNote,
  };
  start += durationSec;
  return scene;
});
const caption =
  "أكبر فخ ممكن يقع فيه أي مشروع: نقيس اللايكات والمشاهدات وننسى النتائج.\n\nالمحتوى الحلو والتصميم اللافت مهمّين، بس لحالهم ما بيبيعوا. اللي بيكبّر المشروع هو التكامل: استراتيجية واضحة، تنفيذ متقن، وقياس مستمر.\n\nتواصل معنا وخلّينا نكون شريكك في نمو أعمالك.";
const copy = CopywriterOutput.parse({
  caption,
  hashtags: ["#إنمو", "#ENMO", "#تسويق_رقمي", "#نمو_الأعمال", "#استراتيجية_تسويق", "#تسويق_الأداء"],
  cta: "تواصل معنا",
  altText:
    "رجل يتحدث للكاميرا أمام ستارة بنفسجية عن أكبر فخ في التسويق: التركيز على اللايكات بدل النتائج، والحل بالتكامل.",
  platformCaptions: [
    { platform: "INSTAGRAM", caption },
    {
      platform: "FACEBOOK",
      caption: `${caption}\n\nإنمو: استراتيجية العلامة، التسويق الرقمي، تصميم وتطوير المواقع، الموشن والفيديو، وتحليل الأداء.`,
    },
  ],
  script: {
    totalDurationSec: Math.round(start * 100) / 100,
    hookTimestampSec: 2.6,
    hookText: "بتعرف شو أكبر فخ ممكن يقع فيه أي مشروع اليوم؟",
    scenes,
  },
  slides: null,
  onScreenText: null,
});
const issues = validateCopy(copy, { brief, brand, post, revision: null });
const text = JSON.stringify(copy);
const stock = STOCK_PHRASES.filter((phrase) => text.toLowerCase().includes(phrase));
console.log("brief: valid against Brief");
console.log("copy: valid against CopywriterOutput");
console.log(`validateCopy issues: ${issues.length}`);
for (const issue of issues)
  console.log(`  - ${issue.path ?? ""}: ${issue.message ?? JSON.stringify(issue)}`);
console.log(
  `house style: stock phrases ${stock.length ? stock.join(", ") : "none"}; em dashes ${text.includes("—") ? "found" : "none"}`,
);
console.log(
  `discovery used: ${brand.discovery?.length} answered questions; voice guide ${brand.brandVoice.length} chars; never show: ${brand.visualStyle.avoid.join(", ")}`,
);

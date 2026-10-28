// The Visual Director's cutaway stills for the ENMO intro, rendered through EnmoOS's HiggsfieldProvider.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { defaultVisualStyle } from "@enmo/shared";
import { HiggsfieldProvider } from "../src";

// Credentials come from the API's env file, as in scripts/talking-head/hf.py: ENMO_API_ENV, or this
// repository's own apps/api/.env.
const envPath =
  process.env.ENMO_API_ENV ?? fileURLToPath(new URL("../../../apps/api/.env", import.meta.url));
const env = await readFile(envPath, "utf8");
const get = (k: string) => env.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.trim() ?? "";
const [keyId, ...rest] = get("HIGGSFIELD_CREDENTIALS").split(":");
const provider = new HiggsfieldProvider({
  keyId: keyId ?? null,
  keySecret: rest.join(":") || null,
  baseUrl: get("HIGGSFIELD_BASE_URL") || "https://api.higgsfield.ai",
  imageModel: "higgsfield-ai/soul/v2/standard",
  videoModel: null,
  fetch: globalThis.fetch,
});
const tokens = {
  ...defaultVisualStyle(),
  palette: {
    primary: "#51D07D",
    secondary: "#1C1C1C",
    accent: "#51D07D",
    background: "#060606",
    text: "#F5F5F4",
  },
  keywords: ["premium 3D render", "minimal", "bold"],
  avoid: ["direct AI-generated look"],
};
const SHOTS: Record<string, string> = {
  mascot:
    "A friendly 3D mascot character for a digital growth agency: a rounded matte-black figure whose head is a bright green ring, small rounded arms, a confident open pose, standing on a dark glossy floor; deep purple and black studio background, soft green rim light, high-end product render, centered, empty space above it",
  designs:
    "Three floating glossy abstract poster designs at different angles in 3D space, smooth gradients of violet and green, soft shadows, dark minimal studio background, elegant product render, centered",
  growth:
    "A rising 3D bar chart made of glossy green glass, five bars growing left to right, a small matte-black rounded mascot standing proudly on the tallest bar, dark purple studio background, soft rim light, product render",
  likes:
    "A floating 3D smartphone seen at a slight angle, glossy pink hearts and white eye shapes bursting out of its screen into the air, dark purple studio background, soft light, product render",
};
const outDir = process.argv[2];
if (!outDir) throw new Error("usage: tsx scripts/gen-visuals.ts <output directory>");
await mkdir(outDir, { recursive: true });
const jobs = await Promise.all(
  Object.entries(SHOTS).map(async ([name, prompt], i) => {
    const { jobId } = await provider.submit({
      kind: "IMAGE",
      prompt,
      negativePrompt: "text, letters, words, logos, watermark, people, faces",
      aspectRatio: "9:16",
      durationSec: null,
      seed: 4200 + i,
      referenceImageUrl: null,
      brand: { name: "ENMO", tokens },
      meta: { shotId: name, sceneText: null, version: 1 },
    });
    return { name, jobId };
  }),
);
for (const job of jobs) {
  for (let i = 0; i < 90; i++) {
    const s = await provider.status(job.jobId);
    if (s.state === "succeeded" && s.outputs?.[0]) {
      const r = await fetch(s.outputs[0].url);
      await writeFile(`${outDir}/${job.name}.png`, Buffer.from(await r.arrayBuffer()));
      console.log(`${job.name}: ok`);
      break;
    }
    if (s.state === "failed" || s.state === "rejected") {
      console.log(`${job.name}: ${s.state} ${s.error ?? ""}`);
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

import { createHash } from "node:crypto";
import type { TranscriptSegment, TranscriptWord } from "@enmo/shared";
import type { TranscribeRequest, Transcription, TranscriptionProvider } from "./types";

/*
 * MockTranscription: the default without an account, and what tests and the keyless demo use. The
 * text is a pure function of the file's name, size and the language asked for, so the same upload
 * always reads the same and a test can pin it. It never opens the file, so the text is a sample
 * (the web app says so) and it claims no length for the recording: the length of its own sentences
 * used to be stored as the file's. It speaks Arabic when asked for "ar", English otherwise, and
 * times every word like a real service would.
 */

const SENTENCES: Readonly<Record<"ar" | "en", readonly string[]>> = {
  en: [
    "Welcome to the shop, today we are showing the new collection.",
    "This is the part customers ask about most, so I will show it up close.",
    "Everything you see here is made by hand and ready to ship this week.",
    "If you want one, send us a message and we will reply within the hour.",
    "That is all for today, thank you for watching.",
  ],
  ar: [
    "مرحبا بكم في متجرنا، اليوم نعرض لكم المجموعة الجديدة.",
    "هذا هو الجزء الذي يسأل عنه الزبائن أكثر، لذلك سأعرضه عن قرب.",
    "كل ما ترونه هنا مصنوع يدويا وجاهز للشحن هذا الأسبوع.",
    "إذا أعجبكم شيء، راسلونا وسنرد عليكم خلال ساعة.",
    "هذا كل شيء لليوم، شكرا لمتابعتكم.",
  ],
};

/** The stretch of the recording one word takes, in ms: long enough to read, short enough to move. */
const WORD_MS = 420;
const PAUSE_MS = 350;

export class MockTranscription implements TranscriptionProvider {
  readonly name = "mock" as const;

  transcribe(request: TranscribeRequest): Promise<Transcription> {
    const language = request.language?.toLowerCase().startsWith("ar") ? "ar" : "en";
    const seed = createHash("sha256")
      .update(`${request.fileName}\n${request.bytes}\n${language}`)
      .digest();
    const pool = SENTENCES[language];
    const count = 3 + (seed[0]! % 3);
    const start = seed[1]! % pool.length;

    const segments: TranscriptSegment[] = [];
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const sentence = pool[(start + i) % pool.length]!;
      const words: TranscriptWord[] = [];
      let at = cursor;
      for (const text of sentence.split(/\s+/)) {
        words.push({ startMs: at, endMs: at + WORD_MS, text });
        at += WORD_MS;
      }
      segments.push({ startMs: cursor, endMs: at, text: sentence, words });
      cursor = at + PAUSE_MS;
    }

    return Promise.resolve({
      language,
      text: segments.map((segment) => segment.text).join(" "),
      segments,
      durationSec: null,
    });
  }
}

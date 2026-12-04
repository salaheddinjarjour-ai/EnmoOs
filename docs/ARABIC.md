# ENMO OS in Arabic

How the app speaks Arabic: the rules the texts follow, the words for things, and how to add one. The
engine is `apps/web/src/i18n`; the texts are `apps/web/src/i18n/ar/*.ts`, by their English.

## Voice

- Plain Modern Standard Arabic that a teammate in Damascus, Cairo or Riyadh reads without stopping.
  Short sentences, everyday words. Say what the English **means**, never word for word: if a
  sentence sounds translated, rewrite it.
- Agency words the team really says are fine: بريف، كابشن، ريل، ستوري، كاروسيل، هاشتاغ.
- **Buttons, menu items and titles** are verbal nouns: حفظ، إضافة مهمة، طلب تعديلات، إرسال إلى الفريق.
  Not imperatives (احفظ) and not "قم بـ".
- **Instructions in sentences** address the reader in the plain singular: اختر عميلًا، اكتب ملاحظتك.
- **People have no gender here.** Never write a verb that has to agree with {name}: "طلب من {name}"
  instead of "طلب {name}", "تمت الموافقة من {name}" instead of "وافق {name}".
- What the system did is passive or تمّ/جرى, what is happening is جارٍ or قيد: تم الحفظ، جارٍ الحفظ…، قيد المراجعة.
- No exclamation marks, no "يرجى" on every line, no "الرجاء". An error says what happened and what to
  do next.

## Writing

- Punctuation is Arabic: ، ؛ ؟. Quotes are «…». The ellipsis is one character (…). Keep `·` as it is.
- Digits are 0–9. A percentage is `93%`.
- Write hamzas, shadda where it avoids a misreading, and tanwin on the letter before the alef: عميلًا، مباشرةً.
- An arrow that means forward points left in Arabic: English `→` becomes `←`, and the back arrow `←`
  becomes `→`.
- Latin stays Latin for services, formats and codes: Higgsfield, Remotion, Claude, OAuth, MP4, 9:16,
  SELF_ONLY, ENMO OS. Platforms are written in Arabic (below).
- Don't start a label with "الـ" unless the thing is the only one: «مهمة جديدة»، «المهام».

## Numbers

An entry that depends on a number gives its forms. `other` is required; `zero` only when a sentence
for none reads better.

```ts
"{count} posts": {
  one: "منشور واحد",
  two: "منشوران",
  few: "{count} منشورات",   // 3–10
  many: "{count} منشورًا",  // 11–99
  other: "{count} منشور",   // 100, 101, …
},
```

The number is the value called `count`. When the one that matters has another name, say which:
`{ by: "total", one: "…", other: "…" }`. With two numbers in a sentence, count one and write the other
after a colon (المكتملة: {done}).

A sentence whose English is the same for every number may still need forms in Arabic.

## Values and tags

`{name}` and `<link>…</link>` are kept exactly, every one of them, in the place the Arabic needs. The
words inside a tag are translated. A value may be Latin, so never attach a letter to it: «إلى {client}»,
not «لـ{client}».

`"Open##state"`: what follows `##` is only a hint telling two meanings of one English word apart.

## Words

| English                                   | Arabic                                     |
| ----------------------------------------- | ------------------------------------------ |
| Home                                      | الرئيسية                                   |
| Overview                                  | نظرة عامة                                  |
| Brief (the place, and the request itself) | البريف / بريف                              |
| EnmoLab, the Lab                          | إنمو لاب                                   |
| Studio                                    | الاستوديو                                  |
| Tasks / task                              | المهام / مهمة                              |
| Projects                                  | المشاريع                                   |
| Calendar                                  | التقويم                                    |
| Publishing plan                           | خطة النشر                                  |
| Results / Metrics                         | النتائج / الأرقام                          |
| What we learned, learning                 | ما تعلّمناه، درس مستفاد                    |
| Clients / client                          | العملاء / عميل                             |
| Approvals / approve / approved            | الموافقات / موافقة / تمت الموافقة          |
| Request changes                           | طلب تعديلات                                |
| Campaign                                  | حملة                                       |
| Post / Reel / Story / Carousel            | منشور / ريل / ستوري / كاروسيل              |
| Deliverable                               | مخرَج، المخرجات                            |
| Caption                                   | الكابشن                                    |
| Hook                                      | الافتتاحية                                 |
| Shot / scene / slide / frame              | لقطة / مشهد / شريحة / إطار                 |
| Take                                      | محاولة                                     |
| Version                                   | نسخة                                       |
| Cut (for a platform)                      | نسخة المنصة                                |
| Footage                                   | الخامات                                    |
| Rendering                                 | قيد التوليد                                |
| Stand-in, placeholder picture             | صورة مؤقتة                                 |
| Test mode, dry run, test run              | وضع التجربة، نشر تجريبي                    |
| Scheduled / Live (a post is out)          | مجدول / تم نشره                            |
| Draft                                     | مسودة                                      |
| Conversation / message                    | محادثة / رسالة                             |
| Agents (the AI team)                      | الوكلاء                                    |
| Manager (agent) / Strategist / Copywriter | المدير / خبير الاستراتيجية / كاتب المحتوى  |
| Visual Director / Adapter                 | المخرج البصري / منسّق المنصات              |
| Publisher / Analyst / Media Buyer         | مسؤول النشر / المحلل / خبير الإعلانات      |
| Admin / Manager (role) / Editor           | مشرف / مدير / محرّر                        |
| Teammate                                  | زميل (or: أحد أعضاء الفريق)                |
| Approval chain / step                     | سلسلة الموافقات / خطوة                     |
| Brand voice / visual style                | نبرة العلامة / الأسلوب البصري              |
| Banned words                              | الكلمات المحظورة                           |
| Skill file                                | ملف المعرفة                                |
| Discovery (answers)                       | الاستكشاف                                  |
| Logo ideas / Brainstorm                   | أفكار الشعار / عصف ذهني                    |
| Audit trail                               | سجل التدقيق                                |
| Agreement, contract                       | اتفاقية، عقد                               |
| Media plan                                | الخطة الإعلانية                            |
| Reach / impressions / views / engagement  | الوصول / مرات الظهور / المشاهدات / التفاعل |
| Baseline (its usual)                      | المعدّل المعتاد                            |
| Token budget                              | حصة التوكن                                 |
| Health / Integrations / Developer         | حالة النظام / التكاملات / المطوّر          |
| Needs attention / needs a person          | بحاجة إلى انتباه / بحاجة إلى شخص           |
| Escalated                                 | بحاجة إلى تدخّل                            |
| Workspace                                 | مساحة العمل                                |
| Teach (the team)                          | التعليم                                    |
| Instagram, Facebook, TikTok               | إنستغرام، فيسبوك، تيك توك                  |
| WhatsApp, YouTube, Meta                   | واتساب، يوتيوب، ميتا                       |

## Adding a text

Write it in English through `t()`, `tPlural()`, `rich()` or `richPlural()` from `@/i18n`, the whole
sentence in one message, then give it its Arabic in the area's file (`common.ts` when two areas say
it). `node scripts/i18n.mjs missing` (in `apps/web`) lists what has none and `leaks` what skips the
translation; `messages.test.ts` fails on both.

Lines the code puts together have helpers, because right to left turns the parts around:

| For                                           | Use                                       |
| --------------------------------------------- | ----------------------------------------- |
| "a, b and c"                                  | `tList(items)`                            |
| "a, b, c"                                     | `commaList(items)` (`lib/comma-list.ts`)  |
| "name · date", parts that may be Latin        | `apart(part)` around each                 |
| A date, a time, a number                      | `Intl` with `intlLocale("en-GB")`         |
| Dollars                                       | `dollars(amount)` (`lib/dollars.ts`)      |
| A time zone                                   | `zoneName(zone)` (`lib/zone-name.ts`)     |
| A name or text somebody typed                 | `<UserText>`, or `dir="auto"` on a block  |
| Two names on a line that may be cut short     | `names-row truncate`                      |
| An arrow that means forward or back           | `flip-rtl`                                |

Styles say start and end (`ms-2`, `text-start`, `border-e`), never left and right.

## What the server says

The API writes English. The web shows it through `tMessage()`, which finds the Arabic by the finished
sentence: `apps/web/src/i18n/ar/server.ts` holds each one as the server makes it, with a `{value}`
wherever the code puts one in. A new message in `apps/api` or `packages/shared` that a person can read
needs its entry there; nothing fails without it, the sentence just stays English.

## What the agents write

Each agent run knows who it writes to (`apps/api/src/services/reader-language.ts`): whoever asked for
the work, else whoever started the campaign, else what most of the team uses. For Arabic the prompt
gains one block (`packages/agents/src/prompts/team-language.ts`) naming the fields the team reads.
Posts stay in the client's language, and prompts for image models in English.

## What people write

People ask for work the way they talk: any dialect, Arabic in Latin letters, English words in between.
Before a conversation does anything, `MANAGER.read` says what a message asks for and, for a picture,
describes it in English for the image model (`apps/api/src/services/read-message.ts`, prompts in
`packages/agents/src/prompts/manager-read.ts`). It runs on `READER_MODEL` while the person waits; when it
can't answer in time the word rules of `packages/shared/src/creation-intent.ts` decide. Words it gets
wrong go in the Manager's skill "Everyday Arabic" (`packages/shared/src/agent-skills.ts`).

What it says back to the person is plain Modern Standard Arabic, like the rest of the app. The examples
in Help (`shell/HelpDialog.tsx`) are the exception: they are in dialect on purpose.

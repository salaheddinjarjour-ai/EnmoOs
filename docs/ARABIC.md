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
sentence in one message, then give it its Arabic in the area's file. `node scripts/i18n.mjs missing`
(in `apps/web`) lists what has none and `leaks` what skips the translation; `messages.test.ts` fails on
both. A text that arrives finished from the server goes through `tMessage()`.

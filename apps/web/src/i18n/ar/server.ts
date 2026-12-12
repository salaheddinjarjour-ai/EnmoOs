import type { Dictionary, Entry } from "../index";

/*
 * The Arabic of the English the server composes (apps/api, packages/*) and of the shared package's
 * labels. Nothing here is asked for by a t() call: tMessage() finds an entry by the finished
 * sentence that arrived, so a key is the server's own sentence with a {value} wherever the code
 * puts one in, the full stop included when it is there. A value is looked up the same way, so a
 * reason inside a sentence is an entry of its own.
 *
 * The server also glues: it drops or adds the last full stop, opens an alert with the post's name,
 * lists reasons line by line. The helpers below write those forms out, so each text is given once.
 */

const each = (entry: Entry, change: (text: string) => string): Entry =>
  typeof entry === "string"
    ? change(entry)
    : (Object.fromEntries(
        Object.entries(entry).map(([form, text]) => [form, form === "by" ? text : change(text)]),
      ) as Entry);

const withoutStop = (text: string): string => text.replace(/\.$/, "");
const withStop = (text: string): string => `${withoutStop(text)}.`;

/** Every entry once more as `english` and `arabic` change it. */
const also = (
  entries: Dictionary,
  english: (text: string) => string,
  arabic: (text: string) => string = english,
): Dictionary =>
  Object.fromEntries(
    Object.entries(entries).map(([key, entry]) => [english(key), each(entry, arabic)]),
  );

/** A reason: it arrives alone, or inside a longer sentence, with its full stop or without. */
const reasons = (entries: Dictionary): Dictionary => ({
  ...also(entries, withoutStop),
  ...also(entries, withStop),
});

/** A reason that is also kept on its post, whose alert opens with the post: "p2: the reason." */
const postReasons = (entries: Dictionary): Dictionary => ({
  ...reasons(entries),
  ...also(reasons(entries), (text) => `p{number}: ${text}`),
});

/**
 * A rule, which comes after the field it is about ("caption: …") and after other rules ("…; …").
 * Read from its end, so whatever sentence it stands in is found by what comes before it.
 */
const listed = (entries: Dictionary): Dictionary => ({
  ...reasons(entries),
  ...also(reasons(entries), (text) => `{before}: ${text}`),
  ...also(
    reasons(entries),
    (text) => `{before}; ${text}`,
    (text) => `{before}؛ ${text}`,
  ),
});

/** A line of a list the server writes into a chat note, with or without lines after it. */
const lines = (entries: Dictionary, mark: string): Dictionary => ({
  ...also(entries, (text) => `${mark}${text}`),
  ...also(entries, (text) => `${mark}${text}\n{rest}`),
});

/** A sentence that may have others after it in the same line. */
const inRow = (entries: Dictionary): Dictionary => ({
  ...also(entries, (text) => `${text} {more}`),
  ...entries,
});

/** The entries made from one word of a short list, for each word of it. */
const forEachOf = (
  rows: readonly (readonly string[])[],
  entries: (...row: string[]) => Dictionary,
): Dictionary => Object.assign({}, ...rows.map((row) => entries(...row))) as Dictionary;

/**
 * "The design can't be saved" for "The design can't be saved: {problem}": what is left of a sentence
 * once the reason at its end has been recognised (see listed).
 */
const withOpenings = (entries: Dictionary): Dictionary => {
  const opening = /: \{(\w+)\}\.?$/;
  const shorter = Object.entries(entries).flatMap(([key, entry]) => {
    const value = opening.exec(key)?.[1];
    return value && typeof entry === "string" && opening.exec(entry)?.[1] === value
      ? [[key.replace(opening, ""), entry.replace(opening, "")] as const]
      : [];
  });
  return { ...Object.fromEntries(shorter), ...entries };
};

const PLATFORMS: readonly (readonly string[])[] = [
  ["Instagram", "إنستغرام"],
  ["Facebook", "فيسبوك"],
  ["TikTok", "تيك توك"],
];

/** As a rule that only the model was meant to read names them. */
const PLATFORM_CODES = PLATFORMS.map(([name, arabic]) => [name!.toUpperCase(), arabic!]);

/**
 * A reason that opens with the platform, once for each: a key that opens with a {value} would also
 * match the end of the longer sentence such a reason is put in.
 */
const perPlatform = (entries: Dictionary, platforms = PLATFORMS): Dictionary =>
  forEachOf(platforms, (platform, arabic) =>
    also(
      entries,
      (text) => text.replaceAll("{platform}", platform),
      (text) => text.replaceAll("{platform}", arabic),
    ),
  );

/** packages/shared: the labels the web shows through i18n/shared.ts. */
const sharedLabels: Dictionary = {
  // enums.ts: the agents, the platforms. (The roles are "Admin##role" and so on.)
  Manager: "المدير",
  Strategist: "خبير الاستراتيجية",
  Copywriter: "كاتب المحتوى",
  "Visual Director": "المخرج البصري",
  Adapter: "منسّق المنصات",
  Analyst: "المحلل",
  Publisher: "مسؤول النشر",
  "Media Buyer": "خبير الإعلانات",
  Instagram: "إنستغرام",
  Facebook: "فيسبوك",
  YouTube: "يوتيوب",
  Vimeo: "فيميو",
  Threads: "ثريدز",
  Snapchat: "سناب شات",
  Pinterest: "بنترست",
  WhatsApp: "واتساب",
  Telegram: "تيليغرام",

  // The codes some rules are written with.
  INSTAGRAM: "إنستغرام",
  FACEBOOK: "فيسبوك",
  TIKTOK: "تيك توك",
  REEL: "ريل",
  STORY: "ستوري",
  CAROUSEL: "كاروسيل",
  STATIC: "صورة ثابتة",
  IMAGE: "صورة",
  VIDEO: "فيديو",

  // progress.ts: what an agent is doing, after its name.
  reviewing: "قيد المراجعة",
  planning: "قيد التخطيط",
  writing: "قيد الكتابة",
  rendering: "قيد التوليد",
  adapting: "قيد التجهيز للمنصات",
  analysing: "قيد التحليل",
  scheduling: "قيد الجدولة",
  "planning the budget": "قيد توزيع الميزانية",

  // contracts/answer.ts: what an answer about a client rests on.
  "Brand voice": "نبرة العلامة",
  "Visual style": "الأسلوب البصري",
  "Words to avoid": "كلمات يجب تجنّبها",
  "Discovery answers": "إجابات الاستكشاف",
  "Client skill file": "ملف المعرفة الخاص بالعميل",
  "General knowledge, not this client's profile": "معرفة عامة، وليس من ملف هذا العميل",

  // design-edit.ts: layouts of the words on a frame.
  "Headline at the bottom": "عنوان في الأسفل",
  "Statement in the centre": "عبارة في الوسط",
  "A line at the top": "سطر في الأعلى",
  "Clean image": "صورة بلا نص",

  // creation-intent.ts: what a message asks for.
  "Do you want one image now, or a campaign I plan with you first?":
    "هل تريد صورة واحدة الآن، أم حملة نخطّط لها معًا أولًا؟",
  "One image now": "صورة واحدة الآن",
  "Plan a campaign": "تخطيط حملة",
  "Just answer me": "إجابة فقط",

  // status.ts: the board's columns.
  Idea: "فكرة",
  Visual: "العمل البصري",
  Approval: "الموافقة",
  Scored: "تم التقييم",

  // contracts/learning.ts: what a learning is about, and the kinds of hook.
  "Hook timing": "توقيت الافتتاحية",
  "Hook type": "نوع الافتتاحية",
  "Post type": "نوع المنشور",
  Pillar: "محور المحتوى",
  "Time of day": "وقت اليوم",
  "Caption length": "طول الكابشن",
  Hashtags: "الهاشتاغات",
  Scenes: "المشاهد",
  Question: "سؤال",
  "Bold claim": "ادّعاء جريء",
  "Curiosity gap": "إثارة الفضول",
  "Visual reveal": "كشف بصري",
  "Problem → solution": "مشكلة ← حل",
  "Social proof": "دليل اجتماعي",
  Sensory: "حسّية",
  "How-to": "شرح عملي",

  // contracts/media-buyer.ts
  Awareness: "الوعي بالعلامة",
  Traffic: "الزيارات",
  Engagement: "التفاعل",
  Leads: "العملاء المحتملون",
  Sales: "المبيعات",
  Reach: "الوصول",
  Impressions: "مرات الظهور",
  "Video views": "مشاهدات الفيديو",
  "Link clicks": "النقرات على الرابط",
  Engagements: "التفاعلات",
  Purchases: "عمليات الشراء",
  "Click-through rate (%)": "نسبة النقر إلى الظهور (%)",
  "Cost per 1,000 impressions": "تكلفة الألف ظهور",
  "Cost per click": "تكلفة النقرة",
  "Cost per result": "تكلفة النتيجة",
  "Return on ad spend (times)": "العائد على الإنفاق الإعلاني (أضعاف)",
  Broad: "جمهور واسع",
  Interest: "حسب الاهتمامات",
  Lookalike: "جمهور مشابه",
  Retargeting: "إعادة استهداف",

  // music-beds.ts
  Pulse: "نبض",
  "steady and confident: a soft kick on every beat, a low pad, a few bright plucks":
    "ثابتة وواثقة: إيقاع ناعم مع كل نبضة، وخلفية منخفضة، ونغمات وترية لامعة متفرقة",
  Warm: "دافئة",
  "unhurried and friendly: a rolling pluck arpeggio over a warm bass, brushed hats":
    "هادئة وودودة: نغمات وترية متتابعة فوق باص دافئ، وإيقاع خفيف",
  Drive: "اندفاع",
  "quick and urgent: a driving eighth-note bass, claps, short lead stabs":
    "سريعة وحماسية: باص متلاحق، وتصفيق، ونغمات قصيرة حادّة",

  // contracts/onboarding.ts: the parts of a client's profile.
  "What the business does": "ما الذي يقدّمه النشاط",
  "Products and services": "المنتجات والخدمات",
  "Who it serves": "لمن يقدّمه",
  Goals: "الأهداف",
  "Banned words": "الكلمات المحظورة",
  Colours: "الألوان",
  Fonts: "الخطوط",
  "Style keywords": "كلمات تصف الأسلوب",
  Imagery: "الصور",
  "Never show": "ما لا يظهر أبدًا",
  "Content themes": "مواضيع المحتوى",
  Competitors: "المنافسون",
  "Skill file": "ملف المعرفة",
  Logo: "الشعار",

  // dto/project.ts
  Good: "جيد",
  "At risk": "في خطر",
  "Offer and contact": "العرض والتواصل",
  "The client accepts the offer": "يقبل العميل العرض",
  "Agreement and signing": "الاتفاق والتوقيع",
  "The contract is signed and the start date is set": "يُوقَّع العقد ويُحدَّد موعد البدء",
  "Analysis and requirements": "التحليل والمتطلبات",
  "The client approves the requirements": "يوافق العميل على المتطلبات",
  Development: "التطوير",
  "A trial version is ready": "تصبح نسخة تجريبية جاهزة",
  "Trial and changes": "التجربة والتعديلات",
  "The client approves the final version": "يوافق العميل على النسخة النهائية",
  "Delivery and training": "التسليم والتدريب",
  "The client signs off the delivery": "يعتمد العميل التسليم",
  "Operation and support": "التشغيل والدعم",
  "Month plan": "خطة الشهر",
  "The client approves the plan": "يوافق العميل على الخطة",
  "Content production": "إنتاج المحتوى",
  "The content is ready for review": "يصبح المحتوى جاهزًا للمراجعة",
  "Client review": "مراجعة العميل",
  "The client approves": "يوافق العميل",
  "All of the month's content is published": "يُنشر كل محتوى الشهر",
  "Report and results": "التقرير والنتائج",
  "The report reaches the client, and next month's plan starts":
    "يصل التقرير إلى العميل، وتبدأ خطة الشهر التالي",
  "System project": "مشروع نظام",
  "Monthly service": "خدمة شهرية",
  Running: "قيد التنفيذ",
  "Waiting to start": "بانتظار البدء",
  "Waiting on the client": "بانتظار العميل",
  Paused: "متوقف مؤقتًا",
  // Each stage's own statuses (PROJECT_STAGES[…].statuses)
  "New lead, not contacted yet": "عميل محتمل جديد، لم نتواصل معه بعد",
  "In contact with the client": "قيد التواصل مع العميل",
  "Meeting booked": "تم تحديد اجتماع",
  "Preparing the offer": "تجهيز العرض",
  "Offer sent, waiting for an answer": "أُرسل العرض، بانتظار الرد",
  "Negotiating the offer": "التفاوض على العرض",
  "On hold": "متوقف مؤقتًا",
  "Not going ahead": "لم يتم الاتفاق",
  "Preparing the contract": "تجهيز العقد",
  "Contract sent for signing": "أُرسل العقد للتوقيع",
  "Changing the contract for the client": "تعديل العقد بطلب العميل",
  "Waiting for the first payment": "بانتظار الدفعة الأولى",
  "Not signed": "لم يُوقَّع العقد",
  "Gathering the requirements": "جمع المتطلبات",
  "Waiting for information from the client": "بانتظار معلومات من العميل",
  "Writing the requirements": "كتابة وثيقة المتطلبات",
  "Requirements sent for approval": "أُرسلت المتطلبات للموافقة",
  "Project cancelled": "أُلغي المشروع",
  Designing: "قيد التصميم",
  "In development": "قيد التطوير",
  "Waiting for content or access from the client": "بانتظار محتوى أو صلاحيات من العميل",
  "Testing it ourselves": "اختبار داخلي",
  "The client is trying it": "العميل يجرّب النسخة",
  "Making the client's changes": "تنفيذ تعديلات العميل",
  "Waiting for the final approval": "بانتظار الموافقة النهائية",
  "Preparing the delivery": "تجهيز التسليم",
  "Training the client's team": "تدريب فريق العميل",
  "Waiting for the client to sign off": "بانتظار اعتماد العميل للتسليم",
  "Waiting for the last payment": "بانتظار الدفعة الأخيرة",
  "Running smoothly": "يعمل بشكل طبيعي",
  "Working on a support request": "العمل على طلب دعم",
  "Support ended": "انتهى الدعم",
  "Writing the plan": "كتابة الخطة",
  "Plan sent for approval": "أُرسلت الخطة للموافقة",
  "Changing the plan": "تعديل الخطة",
  "Service ended": "انتهت الخدمة",
  Shooting: "التصوير",
  "Designing and editing": "التصميم والمونتاج",
  "Writing the captions": "كتابة النصوص",
  "Waiting for material from the client": "بانتظار مواد من العميل",
  "Sent to the client": "أُرسل إلى العميل",
  "Scheduling the posts": "جدولة المنشورات",
  "Posts going out": "المنشورات قيد النشر",
  "Writing the report": "كتابة التقرير",
  "Report sent": "أُرسل التقرير",
  "Going over the results with the client": "مراجعة النتائج مع العميل",

  // dto/provider-usage.ts, and the words of its counts (services/provider-usage.ts)
  Visuals: "الصور والفيديو",
  Transcripts: "تفريغ الكلام",
  Clips: "المقاطع",
  runs: "مرات التشغيل",
  "input tokens": "توكن مُدخلة",
  "output tokens": "توكن ناتجة",
  "cached tokens read": "توكن من الذاكرة المؤقتة",
  images: "صور",
  videos: "فيديوهات",
  "seconds of video": "ثوانٍ من الفيديو",
  transcripts: "نصوص تفريغ",
  "minutes of audio": "دقائق من الصوت",
  "clips rendered": "مقاطع تم توليدها",
  "posts published": "منشورات منشورة",
  "this server": "هذا الخادم",
  "dry run": "نشر تجريبي",

  // dto/team-task.ts
  Low: "منخفضة",
  Medium: "متوسطة",
  High: "عالية",
  Urgent: "عاجلة",
  "Not started yet": "لم تبدأ بعد",
  "Someone is on it": "هناك من يعمل عليها",
  "Done, waiting for someone to approve it": "أُنجزت، وتنتظر موافقة أحد أعضاء الفريق",
  Finished: "منتهية",
  "To do": "للتنفيذ",

  // team-map.ts: what one agent hands to the next.
  "approved plan": "الخطة المعتمدة",
  "angle and hook": "الزاوية والافتتاحية",
  copy: "النص",
  "accepted takes": "المحاولات المقبولة",
  "platform variants": "نسخ المنصات",
  "QA revision": "تعديل بعد المراجعة",
  "approved post": "المنشور المعتمد",
  "published posts": "المنشورات المنشورة",
  learnings: "الدروس المستفادة",
  "campaign plan": "خطة الحملة",

  // The fixed notes: dto/contract.ts, clip-post.ts, contracts/logo.ts, contracts/quick-image.ts.
  "Accepting means typing your full name and choosing I agree. ENMO keeps your name, the time, your internet address and the exact text you read. It is a typed-name acceptance, not a qualified electronic signature.":
    "القبول يعني كتابة اسمك الكامل واختيار «أوافق». تحتفظ ENMO باسمك ووقت القبول وعنوانك على الإنترنت والنص الذي قرأته كما هو. هذا قبول بكتابة الاسم، وليس توقيعًا إلكترونيًا مؤهَّلًا.",
  "No agent can rewrite a post made from a clip. To change it, edit the caption yourself: saving the edit sends the post back to approval.":
    "لا يمكن لأي وكيل إعادة كتابة منشور مصنوع من مقطع. لتغييره عدّل الكابشن بنفسك، وحفظ التعديل يعيد المنشور إلى الموافقة.",
  "Made by hand from a clip of the client's footage. No agent wrote or checked it: the video is the finished clip as it was cut, and the caption is a teammate's.":
    "صُنع يدويًا من مقطع من خامات العميل. لم يكتبه أو يراجعه أي وكيل: الفيديو هو المقطع النهائي كما قُصّ، والكابشن من أحد أعضاء الفريق.",
  "Watch the clip": "شاهد المقطع",
  "Short clip": "مقطع قصير",
  "Short video: {title}": "فيديو قصير: {title}",
  "The finished clip, as it was cut from the recording.": "المقطع النهائي، كما قُصّ من التسجيل.",
  "Logos here don't show people. Try a shape or a symbol.":
    "الشعارات هنا لا تُظهر أشخاصًا. جرّب شكلًا أو رمزًا.",
  "I won't make that one. Pictures here keep people modestly dressed, so describe it another way and I'll make it.":
    "لن أنفّذ هذه الصورة. الأشخاص في الصور هنا يظهرون بلباس محتشم دائمًا، فصِفها بطريقة أخرى وسأنفّذها.",
  "The newest version of this picture was made in Design. Change it there and bring it in again, or ask me for a new picture.":
    "أحدث نسخة من هذه الصورة صُنعت في مساحة التصميم. عدّلها هناك وأعد استيرادها، أو اطلب مني صورة جديدة.",
  "A logo has its own place. Open Logo ideas in the menu and I'll draw three concepts there.":
    "للشعار مكانه الخاص. افتح «أفكار الشعار» من القائمة وسأرسم لك ثلاثة تصورات هناك.",
  "Answer on the Profile tab and the profile fills itself.":
    "أجب في تبويب الملف التعريفي ليكتمل الملف من تلقاء نفسه.",
  "Still open after the automatic revision:": "ما زال بحاجة إلى حل بعد التعديل التلقائي:",
  "Changes asked for after version {version}:": "تعديلات مطلوبة بعد النسخة {version}:",

  // dto/media-plan.ts (mediaPlanApprovalBlock), dto/upload.ts (uploadKindLabel, refuseUpload)
  "Only a plan that is waiting for approval can be approved.":
    "لا يمكن الموافقة إلا على خطة تنتظر الموافقة.",
  "You asked for this plan, so someone else has to approve it.":
    "أنت من طلب هذه الخطة، لذا يجب أن يوافق عليها شخص آخر.",
  "footage file": "ملف خامات",
  "voice note": "ملاحظة صوتية",
  "brand file": "ملف هوية",
  "reference file": "ملف مرجعي",
  "A {kind} can't be a {type} file": "نوع الملف {type} غير مقبول هنا ({kind})",
  "A {kind} can't be a file of that type": "هذا النوع من الملفات غير مقبول هنا ({kind})",
  "That file is empty": "هذا الملف فارغ",
  "That file is {weight}; a {kind} can be at most {allowed}":
    "حجم هذا الملف {weight}، والحد الأقصى هنا {allowed} ({kind})",

  // approval-chain.ts (describeShortfall, the chain's first step)
  "needs 1 approval, but no active teammate can approve it":
    "تحتاج إلى موافقة واحدة، ولا يوجد عضو نشط في الفريق يستطيع الموافقة عليها",
  "needs {count} approvals, but no active teammate can approve it": {
    two: "تحتاج إلى موافقتين، ولا يوجد عضو نشط في الفريق يستطيع الموافقة عليها",
    few: "تحتاج إلى {count} موافقات، ولا يوجد عضو نشط في الفريق يستطيع الموافقة عليها",
    other: "تحتاج إلى {count} موافقة، ولا يوجد عضو نشط في الفريق يستطيع الموافقة عليها",
  },
  "needs {count} approvals, but only 1 active teammate can approve it": {
    two: "تحتاج إلى موافقتين، ولا يستطيع الموافقة عليها سوى عضو نشط واحد في الفريق",
    few: "تحتاج إلى {count} موافقات، ولا يستطيع الموافقة عليها سوى عضو نشط واحد في الفريق",
    other: "تحتاج إلى {count} موافقة، ولا يستطيع الموافقة عليها سوى عضو نشط واحد في الفريق",
  },
  "needs {count} approvals, but only {eligible} active teammates can approve it": {
    few: "تحتاج إلى {count} موافقات، وعدد من يستطيعون الموافقة عليها الآن {eligible} فقط",
    other: "تحتاج إلى {count} موافقة، وعدد من يستطيعون الموافقة عليها الآن {eligible} فقط",
  },
  "Manager review": "مراجعة المدير",

  // clip-post.ts (clipLengthProblem)
  "A post's video can run at most {most} seconds; this clip runs {length}.": {
    by: "most",
    few: "أقصى طول لفيديو المنشور {most} ثوانٍ، وطول هذا المقطع {length}.",
    other: "أقصى طول لفيديو المنشور {most} ثانية، وطول هذا المقطع {length}.",
  },
  "{platform} takes videos of {least} to {most} seconds; this clip runs {length} seconds.": {
    by: "most",
    few: "الفيديو على {platform} يجب أن يكون بين {least} و{most} ثوانٍ، وطول هذا المقطع {length} ثانية.",
    other:
      "الفيديو على {platform} يجب أن يكون بين {least} و{most} ثانية، وطول هذا المقطع {length} ثانية.",
  },

  // dto/schedule-plan.ts: how sure a suggested time is.
  "None of this client's {platform} posts has been measured yet: the time comes from {same}'s usual good hours and the client's time zone.":
    "لم تُقَس نتائج أي منشور لهذا العميل على {platform} بعد: الوقت مأخوذ من الساعات الجيدة المعتادة على {same} ومن المنطقة الزمنية للعميل.",
  "Only {count} of this client's {platform} posts measured so far: the time leans on {same}'s usual good hours and the client's time zone.":
    {
      one: "منشور واحد فقط لهذا العميل على {platform} قيست نتائجه حتى الآن: الوقت يعتمد على الساعات الجيدة المعتادة على {same} وعلى المنطقة الزمنية للعميل.",
      two: "منشوران فقط لهذا العميل على {platform} قيست نتائجهما حتى الآن: الوقت يعتمد على الساعات الجيدة المعتادة على {same} وعلى المنطقة الزمنية للعميل.",
      few: "{count} منشورات فقط لهذا العميل على {platform} قيست نتائجها حتى الآن: الوقت يعتمد على الساعات الجيدة المعتادة على {same} وعلى المنطقة الزمنية للعميل.",
      other:
        "{count} منشورًا فقط لهذا العميل على {platform} قيست نتائجها حتى الآن: الوقت يعتمد على الساعات الجيدة المعتادة على {same} وعلى المنطقة الزمنية للعميل.",
    },
  "{count} measured {platform} posts, none of them at this day and hour.": {
    few: "{count} منشورات على {platform} قيست نتائجها، وليس بينها ما نُشر في هذا اليوم وهذه الساعة.",
    many: "{count} منشورًا على {platform} قيست نتائجها، وليس بينها ما نُشر في هذا اليوم وهذه الساعة.",
    other:
      "{count} منشور على {platform} قيست نتائجها، وليس بينها ما نُشر في هذا اليوم وهذه الساعة.",
  },
  "{count} measured {platform} posts, {same} of them at this day and hour.": {
    few: "{count} منشورات على {platform} قيست نتائجها، منها في هذا اليوم وهذه الساعة: {same}.",
    many: "{count} منشورًا على {platform} قيست نتائجها، منها في هذا اليوم وهذه الساعة: {same}.",
    other: "{count} منشور على {platform} قيست نتائجها، منها في هذا اليوم وهذه الساعة: {same}.",
  },

  // discovery.ts: the questionnaire's file.
  'The file isn\'t UTF-8, so its Arabic would be lost. Save the sheet as "CSV UTF-8" and try again.':
    "الملف ليس بترميز UTF-8، وستضيع حروفه العربية. احفظ الجدول بصيغة «CSV UTF-8» ثم أعد المحاولة.",
  "No Question and Answer columns found. Export the questionnaire sheet, header row included, as CSV.":
    "لم نجد عمودَي Question وAnswer. صدّر جدول الاستبيان بصيغة CSV مع صف العناوين.",
  "No questions found. Export the questionnaire sheet as CSV.":
    "لم نجد أي أسئلة. صدّر جدول الاستبيان بصيغة CSV.",
};

/** What zod says by itself, for the checks the forms and the API use. */
const zodDefaults: Dictionary = {
  "Request validation failed": "بعض البيانات غير صالحة",
  "Validation failed": "بعض البيانات غير صالحة",
  "Invalid value": "قيمة غير صالحة",
  "Invalid input": "قيمة غير صالحة",
  "Invalid input: expected {type}, received undefined": "هذا الحقل مطلوب",
  "Invalid input: expected {type}, received null": "هذا الحقل مطلوب",
  "Invalid input: expected int, received number": "اكتب عددًا صحيحًا",
  "Invalid input: expected number, received {other}": "اكتب رقمًا",
  "Invalid input: expected string, received {other}": "اكتب نصًا",
  "Invalid input: expected {type}, received {other}":
    "قيمة غير صالحة (المطلوب {type}، والمُدخل {other})",
  "Invalid input: expected {value}": "قيمة غير صالحة (المطلوب {value})",
  "Invalid input: more than one option matched": "القيمة تطابق أكثر من خيار",
  "Invalid option: expected one of {options}": "خيار غير صالح. الخيارات المتاحة: {options}",
  "Invalid discriminator value. Expected {options}": "خيار غير صالح. الخيارات المتاحة: {options}",
  "Invalid email address": "عنوان بريد إلكتروني غير صالح",
  "Invalid URL": "رابط غير صالح",
  "Invalid ISO date": "تاريخ غير صالح",
  "Invalid ISO datetime": "تاريخ ووقت غير صالحين",
  "Invalid ISO time": "وقت غير صالح",
  "Invalid base64-encoded string": "ملف غير صالح",
  "Invalid string: must match pattern {pattern}": "الصيغة غير صحيحة",
  'Invalid string: must start with "{start}"': "يجب أن تكون بداية النص «{start}»",
  'Invalid string: must end with "{end}"': "يجب أن تكون نهاية النص «{end}»",
  'Invalid string: must include "{text}"': "يجب أن يحتوي النص على «{text}»",
  "Invalid number: must be a multiple of {count}": "يجب أن يكون الرقم من مضاعفات {count}",
  "Invalid key in {place}": "مفتاح غير صالح",
  "Invalid value in {place}": "قيمة غير صالحة",
  "Unrecognized key: {key}": "حقل غير معروف: {key}",
  "Unrecognized keys: {keys}": "حقول غير معروفة: {keys}",
  "Too small: expected string to have >=1 characters": "هذا الحقل مطلوب",
  "Too small: expected string to have >={count} characters": {
    two: "اكتب حرفين على الأقل",
    few: "اكتب {count} أحرف على الأقل",
    many: "اكتب {count} حرفًا على الأقل",
    other: "اكتب {count} حرف على الأقل",
  },
  "Too small: expected string to have exactly {count} characters": {
    two: "يجب أن يتكوّن النص من حرفين",
    few: "يجب أن يتكوّن النص من {count} أحرف",
    many: "يجب أن يتكوّن النص من {count} حرفًا",
    other: "يجب أن يتكوّن النص من {count} حرف",
  },
  "Too big: expected string to have <={count} characters": {
    few: "النص أطول من اللازم: الحد الأقصى {count} أحرف",
    many: "النص أطول من اللازم: الحد الأقصى {count} حرفًا",
    other: "النص أطول من اللازم: الحد الأقصى {count} حرف",
  },
  "Too big: expected string to have exactly {count} characters": {
    two: "يجب أن يتكوّن النص من حرفين",
    few: "يجب أن يتكوّن النص من {count} أحرف",
    many: "يجب أن يتكوّن النص من {count} حرفًا",
    other: "يجب أن يتكوّن النص من {count} حرف",
  },
  "Too small: expected array to have >=1 items": "اختر عنصرًا واحدًا على الأقل",
  "Too small: expected array to have >={count} items": {
    two: "اختر عنصرين على الأقل",
    few: "اختر {count} عناصر على الأقل",
    other: "اختر {count} عنصرًا على الأقل",
  },
  "Too big: expected array to have <={count} items": {
    one: "الحد الأقصى عنصر واحد",
    two: "الحد الأقصى عنصران",
    few: "الحد الأقصى {count} عناصر",
    other: "الحد الأقصى {count} عنصرًا",
  },
  "Too small: expected number to be >0": "اكتب رقمًا أكبر من صفر",
  "Too small: expected number to be >{least}": "اكتب رقمًا أكبر من {least}",
  "Too small: expected number to be >={least}": "يجب ألا يقل الرقم عن {least}",
  "Too big: expected number to be <{most}": "اكتب رقمًا أصغر من {most}",
  "Too big: expected number to be <={most}": "يجب ألا يزيد الرقم عن {most}",
  "Too small: expected int to be >{least}": "اكتب رقمًا أكبر من {least}",
  "Too small: expected int to be >={least}": "يجب ألا يقل الرقم عن {least}",
  "Too big: expected int to be <={most}": "يجب ألا يزيد الرقم عن {most}",
};

/** The messages the DTOs of packages/shared give their own checks. */
const dtoMessages: Dictionary = {
  // approval-chain.ts, dto/approval.ts
  "Roles must be unique": "لا يمكن تكرار الدور نفسه",
  "Users must be unique": "لا يمكن تكرار الشخص نفسه",
  "A step needs at least one approver role or user":
    "تحتاج كل خطوة إلى دور واحد أو شخص واحد على الأقل للموافقة",
  "minApprovals exceeds the number of named approvers":
    "عدد الموافقات المطلوبة أكبر من عدد الأشخاص المحدَّدين",
  "Pick what should change: copy, visual or both":
    "اختر ما الذي يجب تعديله: النص أو العمل البصري أو كلاهما",
  "Duplicate ids": "هناك عناصر مكررة",

  // dto/auth.ts, dto/user.ts
  "Use at least {count} characters": {
    few: "استخدم {count} أحرف على الأقل",
    other: "استخدم {count} حرفًا على الأقل",
  },
  "The new password must differ from the current one":
    "يجب أن تختلف كلمة المرور الجديدة عن الحالية",
  "Write the number with its country code, like +20 100 123 4567":
    "اكتب الرقم مع رمز الدولة، مثل \u200e+20 100 123 4567",
  "Provide role and/or isActive": "حدّد الدور أو حالة الحساب",

  // dto/brainstorm.ts, dto/common.ts, dto/conversation.ts, dto/thread.ts
  "Use a full link, starting with https://": "استخدم رابطًا كاملًا يبدأ بـ \u200ehttps://",
  "Write the note first": "اكتب الملاحظة أولًا",
  "Nothing to update": "لا يوجد ما يمكن تحديثه",
  "Can't be blank": "هذا الحقل مطلوب",

  // dto/calendar.ts, dto/results.ts, dto/schedule-plan.ts
  "`to` can't be before `from`": "لا يمكن أن تسبق نهاية المدة بدايتها",
  "At most {count} days at a time": {
    few: "الحد الأقصى {count} أيام في المرة الواحدة",
    other: "الحد الأقصى {count} يومًا في المرة الواحدة",
  },
  "Give both from and to, or neither": "حدّد بداية المدة ونهايتها معًا، أو اتركهما فارغتين",
  "The range ends before it starts": "المدة تنتهي قبل أن تبدأ",
  "A range covers at most {count} days": "أقصى مدة هي {count} يومًا",
  "The period ends before it starts": "الفترة تنتهي قبل أن تبدأ",
  "A report covers at most {count} days": "أقصى فترة للتقرير هي {count} يومًا",
  "Nothing to change": "لا يوجد ما يمكن تغييره",
  "A time like 18:30": "اكتب الوقت هكذا: 18:30",

  // dto/client-connections.ts
  "Use the ad account id as Meta writes it: act_ and digits":
    "استخدم معرّف الحساب الإعلاني كما تكتبه ميتا: act_\u200e ثم أرقام",
  "Use the organization's number, or urn:li:organization: and the number":
    "استخدم رقم المؤسسة، أو urn:li:organization: يليها الرقم",
  "Use the advertiser id: digits only": "استخدم معرّف المعلن: أرقام فقط",
  "Use international format: + and the country code":
    "استخدم الصيغة الدولية: علامة + ثم رمز الدولة",
  "Use the chat's number, or @name for a public channel":
    "استخدم رقم المحادثة، أو \u200e@name لقناة عامة",
  "Use the folder id from its link, not the whole link":
    "استخدم معرّف المجلد الموجود في رابطه، وليس الرابط كله",
  "Use the brand template id: letters and digits only":
    "استخدم معرّف قالب العلامة: حروف وأرقام لاتينية فقط",
  "Use the voice id: letters and digits only": "استخدم معرّف الصوت: حروف وأرقام لاتينية فقط",

  // dto/client.ts, dto/client-profile.ts, dto/client-onboarding.ts, dto/client-review.ts
  "Use lowercase letters, digits and single hyphens":
    "استخدم حروفًا لاتينية صغيرة وأرقامًا وشرطات مفردة",
  "Unknown IANA time zone": "منطقة زمنية غير معروفة",
  "Platforms must be unique": "لا يمكن تكرار المنصة نفسها",
  "Use a full https:// address": "استخدم عنوانًا كاملًا يبدأ بـ \u200ehttps://",
  "Choose something to accept": "اختر ما تريد قبوله",
  "Choose something to apply": "اختر ما تريد تطبيقه",
  "Say what you would like changed": "اكتب ما الذي تريد تعديله",
  "Expected a #RRGGBB colour": "اكتب اللون بصيغة \u200e#RRGGBB",

  // dto/contract.ts, dto/share-link.ts
  "Use a three-letter currency code, like USD": "استخدم رمز عملة من ثلاثة أحرف، مثل USD",
  "The end date can't be before the start date": "لا يمكن أن يسبق تاريخ النهاية تاريخ البداية",
  "Say who the link is for": "اكتب لمن هذا الرابط",
  "A review link names a campaign, a report link a report and a contract link a contract":
    "رابط المراجعة يحتاج إلى حملة، ورابط التقرير إلى تقرير، ورابط العقد إلى عقد",

  // dto/project.ts, dto/team-task.ts
  "Give the project a name": "اكتب اسمًا للمشروع",
  "Keep the name under {count} characters": {
    few: "الحد الأقصى للاسم {count} أحرف",
    many: "الحد الأقصى للاسم {count} حرفًا",
    other: "الحد الأقصى للاسم {count} حرف",
  },
  "Check the e-mail": "تحقّق من البريد الإلكتروني",
  "Change at least one field": "غيّر حقلًا واحدًا على الأقل",
  "Keep it under {count} characters": {
    few: "الحد الأقصى {count} أحرف",
    many: "الحد الأقصى {count} حرفًا",
    other: "الحد الأقصى {count} حرف",
  },
  "Give the task a title": "اكتب عنوانًا للمهمة",
  "Keep the title under {count} characters": {
    few: "الحد الأقصى للعنوان {count} أحرف",
    many: "الحد الأقصى للعنوان {count} حرفًا",
    other: "الحد الأقصى للعنوان {count} حرف",
  },
  "A task can go to {count} people at most": {
    few: "يمكن إسناد المهمة إلى {count} أشخاص كحد أقصى",
    other: "يمكن إسناد المهمة إلى {count} شخصًا كحد أقصى",
  },
  "Someone is listed twice": "هناك شخص مكرر",
  "Write the comment first": "اكتب التعليق أولًا",

  // contracts/logo.ts, dto/team.ts, dto/upload.ts
  "Type the business name": "اكتب اسم النشاط",
  "Send either text or contentBase64": "أرسل نصًا أو ملفًا، وليس كليهما",
  "Use a language code such as ar or en": "استخدم رمز لغة مثل ar أو en",
};

/** What was asked for and isn't there: lib/errors.ts writes "{what} not found". */
const notFound: Dictionary = forEachOf(
  [
    ["Agent run", "لم نجد تشغيل الوكيل هذا"],
    ["Approval request", "لم نجد طلب الموافقة هذا"],
    ["Asset", "لم نجد هذا الملف البصري"],
    ["Brainstorm item", "لم نجد هذه الفكرة"],
    ["Brand kit proposal", "لم نجد مقترح الهوية هذا"],
    ["Campaign", "لم نجد هذه الحملة"],
    ["Client answer", "لم نجد ردّ العميل هذا"],
    ["Client", "لم نجد هذا العميل"],
    ["Clip", "لم نجد هذا المقطع"],
    ["Contract", "لم نجد هذا العقد"],
    ["Conversation", "لم نجد هذه المحادثة"],
    ["Cut version", "لم نجد هذه النسخة"],
    ["Design file", "لم نجد ملف التصميم هذا"],
    ["File", "لم نجد هذا الملف"],
    ["Health item", "لم نجد هذا البند في حالة النظام"],
    ["Invite", "لم نجد هذه الدعوة"],
    ["Link", "لم نجد هذا الرابط"],
    ["Media plan", "لم نجد هذه الخطة الإعلانية"],
    ["Message", "لم نجد هذه الرسالة"],
    ["Onboarding proposal", "لم نجد مقترح الملف التعريفي هذا"],
    ["Onboarding questions", "لم نجد أسئلة الإعداد هذه"],
    ["Picture", "لم نجد هذه الصورة"],
    ["Plan", "لم نجد هذه الخطة"],
    ["Post", "لم نجد هذا المنشور"],
    ["Project", "لم نجد هذا المشروع"],
    ["Publish job", "لم نجد عملية النشر هذه"],
    ["Question", "لم نجد هذا السؤال"],
    ["Report", "لم نجد هذا التقرير"],
    ["Resource", "لم نجد ما تبحث عنه"],
    ["Skill file version", "لم نجد هذه النسخة من ملف المعرفة"],
    ["Social account", "لم نجد هذا الحساب"],
    ["Suggested time", "لم نجد هذا الوقت المقترح"],
    ["Task to place it above", "لم نجد المهمة المطلوب الوضع فوقها"],
    ["Task", "لم نجد هذه المهمة"],
    ["Teammate", "لم نجد هذا الزميل"],
    ["Thread", "لم نجد هذه المحادثة"],
    ["Transcript", "لم نجد نص التفريغ هذا"],
    ["Upload", "لم نجد هذا الملف المرفوع"],
    ["User", "لم نجد هذا المستخدم"],
    ["Voice note", "لم نجد هذه الملاحظة الصوتية"],
  ],
  (what, arabic) => ({ [`${what} not found`]: arabic }),
);

/** plugins, lib and routes: errors any screen can meet. */
const generalErrors: Dictionary = {
  "Sign in to continue": "سجّل الدخول للمتابعة",
  "You don't have permission to do that": "ليس لديك صلاحية لهذا",
  "Something went wrong": "حدث خطأ ما",
  "Something went wrong.": "حدث خطأ ما.",
  "Request failed": "تعذّر تنفيذ الطلب",
  "That already exists": "هذا موجود من قبل",
  "Someone else changed this at the same moment; try again":
    "غيّر شخص آخر هذا في اللحظة نفسها. أعد المحاولة",
  "Route {method} {path} not found": "هذا العنوان غير موجود على الخادم: {method} {path}",
  "Request origin not allowed": "الطلب من عنوان غير مسموح به",
  "Send the request body as JSON (application/json)":
    "يجب إرسال محتوى الطلب بصيغة JSON \u200f(application/json)",
  "Rate limit exceeded, retry in {time}": "طلبات كثيرة في وقت قصير. أعد المحاولة بعد قليل",
  "Request body is too large": "حجم الطلب أكبر من المسموح",
  "Unsupported Media Type": "نوع الملف غير مدعوم",
  "Unsupported Media Type: {type}": "نوع الملف غير مدعوم: {type}",
  "Body cannot be empty when content-type is set to 'application/json'": "الطلب فارغ",
  "Body is not valid JSON but content-type is set to 'application/json'": "محتوى الطلب غير صالح",
  "The job queue is unavailable, try again shortly":
    "نظام تنفيذ الأعمال غير متاح الآن. أعد المحاولة بعد قليل",

  // routes: too many at once
  "Too many sign-in attempts. Try again in {seconds}s.": {
    by: "seconds",
    one: "محاولات دخول كثيرة. أعد المحاولة بعد ثانية واحدة.",
    two: "محاولات دخول كثيرة. أعد المحاولة بعد ثانيتين.",
    few: "محاولات دخول كثيرة. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "محاولات دخول كثيرة. أعد المحاولة بعد {seconds} ثانية.",
  },
  "Too many attempts. Try again in {seconds}s.": {
    by: "seconds",
    one: "محاولات كثيرة. أعد المحاولة بعد ثانية واحدة.",
    two: "محاولات كثيرة. أعد المحاولة بعد ثانيتين.",
    few: "محاولات كثيرة. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "محاولات كثيرة. أعد المحاولة بعد {seconds} ثانية.",
  },
  "Too many requests. Try again in a little while, or ask an admin directly.":
    "طلبات كثيرة. أعد المحاولة بعد قليل، أو اطلب من أحد المشرفين مباشرةً.",
  "Too many requests. Try again in {seconds} seconds.": {
    by: "seconds",
    one: "طلبات كثيرة. أعد المحاولة بعد ثانية واحدة.",
    two: "طلبات كثيرة. أعد المحاولة بعد ثانيتين.",
    few: "طلبات كثيرة. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "طلبات كثيرة. أعد المحاولة بعد {seconds} ثانية.",
  },
  "The workspace was opened too often. Try again in {seconds}s.": {
    by: "seconds",
    one: "فُتحت مساحة التصميم مرات كثيرة. أعد المحاولة بعد ثانية واحدة.",
    two: "فُتحت مساحة التصميم مرات كثيرة. أعد المحاولة بعد ثانيتين.",
    few: "فُتحت مساحة التصميم مرات كثيرة. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "فُتحت مساحة التصميم مرات كثيرة. أعد المحاولة بعد {seconds} ثانية.",
  },
  "Too many files were brought in. Try again in {seconds}s.": {
    by: "seconds",
    one: "استُوردت ملفات كثيرة في وقت قصير. أعد المحاولة بعد ثانية واحدة.",
    two: "استُوردت ملفات كثيرة في وقت قصير. أعد المحاولة بعد ثانيتين.",
    few: "استُوردت ملفات كثيرة في وقت قصير. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "استُوردت ملفات كثيرة في وقت قصير. أعد المحاولة بعد {seconds} ثانية.",
  },
  "You are starting uploads too fast. Try again in {seconds}s.": {
    by: "seconds",
    one: "بدأت رفع ملفات كثيرة في وقت قصير. أعد المحاولة بعد ثانية واحدة.",
    two: "بدأت رفع ملفات كثيرة في وقت قصير. أعد المحاولة بعد ثانيتين.",
    few: "بدأت رفع ملفات كثيرة في وقت قصير. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "بدأت رفع ملفات كثيرة في وقت قصير. أعد المحاولة بعد {seconds} ثانية.",
  },

  // routes/events.ts, routes/health.ts, realtime/sse.ts
  "Live updates are unavailable right now": "التحديثات المباشرة غير متاحة الآن",
  "Redis is {status}": "حالة Redis: {status}",
  "Last-Event-ID must be an event id this stream sent": "تعذّرت متابعة التحديثات. أعد تحميل الصفحة",
  "Missed more than {count} events; reload everything":
    "فاتتك تحديثات كثيرة (أكثر من {count}). أعد تحميل الصفحة",
};

/** services: accounts, invites, passwords, people. */
const accountErrors: Dictionary = {
  // services/auth.ts, services/users.ts
  "Invalid email or password": "البريد الإلكتروني أو كلمة المرور غير صحيحة",
  "Current password is incorrect": "كلمة المرور الحالية غير صحيحة",
  "You can change only your own WhatsApp number": "يمكنك تغيير رقم الواتساب الخاص بك فقط",
  "You can't change your own role or deactivate yourself":
    "لا يمكنك تغيير دورك أو تعطيل حسابك بنفسك",
  "There must always be at least one active admin": "يجب أن يبقى مشرف نشط واحد على الأقل",
  "A user with the email {email} already exists": "يوجد مستخدم بالبريد {email} من قبل",
  "You're the only admin. Make someone else an admin first, then delete your account.":
    "أنت المشرف الوحيد. اجعل أحد أعضاء الفريق مشرفًا أولًا، ثم احذف حسابك.",
  "Deleted accounts can't be reactivated or changed": "لا يمكن إعادة تفعيل حساب محذوف أو تعديله",

  // services/invites.ts
  "This invite link is invalid or has expired": "رابط الدعوة هذا غير صالح أو انتهت صلاحيته",
  "An account with this email already exists": "يوجد حساب بهذا البريد من قبل",
  "This invite has already been accepted": "قُبلت هذه الدعوة من قبل",

  // services/password-resets.ts
  "This reset link is invalid or has expired":
    "رابط إعادة تعيين كلمة المرور غير صالح أو انتهت صلاحيته",
  "That isn't your password": "كلمة المرور هذه غير صحيحة",
  "Change your own password from the account menu, or ask another admin":
    "غيّر كلمة مرورك من قائمة الحساب، أو اطلب ذلك من مشرف آخر",
  "{name} is deactivated. Reactivate them first": "حساب {name} معطَّل. أعد تفعيله أولًا",
  // Kept in one piece, or the two halves of the address would change places.
  "{account}@{domain} is deactivated": "الحساب \u2066{account}@{domain}\u2069 معطَّل",
};

/** services: clients, their setup, profile and website. */
const clientErrors: Dictionary = {
  // services/clients.ts, services/client-connections.ts, services/client-setup.ts
  "Could not reserve a unique slug; retry": "تعذّر حجز معرّف مميز للعميل. أعد المحاولة",
  "A logo can't be set from an address. Use the brand kit's logo: it copies the picture into our storage.":
    "لا يمكن تحديد الشعار بعنوان على الإنترنت. استخدم شعار الهوية البصرية: تُنسخ الصورة إلى التخزين لدينا.",
  "This client is archived and can no longer be changed": "هذا العميل مؤرشف ولا يمكن تعديله",
  'The slug "{slug}" is already used by another client': "المعرّف «{slug}» مستخدم لعميل آخر",
  "Approval chain names users who don't exist or are deactivated":
    "سلسلة الموافقات تضم أشخاصًا غير موجودين أو حساباتهم معطَّلة",
  'Approval step {step} ("{name}") {problem}': "خطوة الموافقة {step} («{name}»): {problem}",
  "Finish setting up {client} first: open its project, then brief it.":
    "أكمل إعداد {client} أولًا: افتح مشروعه، ثم اكتب البريف.",
  "You've started {count} client projects this hour. Please try again in a while, or ask a manager.":
    {
      few: "بدأت {count} مشاريع لعملاء خلال هذه الساعة. أعد المحاولة بعد قليل، أو اطلب من أحد المديرين.",
      other:
        "بدأت {count} مشروعًا لعملاء خلال هذه الساعة. أعد المحاولة بعد قليل، أو اطلب من أحد المديرين.",
    },
  "This client's setup is finished. A manager or an admin changes its profile from here.":
    "اكتمل إعداد هذا العميل. تعديل ملفه من الآن متاح للمديرين والمشرفين.",
  "Only a manager, an admin or the person setting this client up can change its profile.":
    "تعديل ملف هذا العميل متاح للمديرين والمشرفين ولمن يتولى إعداده فقط.",

  // services/client-skill.ts
  "The skill file was changed by someone else since you opened it. Reload to see it.":
    "غيّر شخص آخر ملف المعرفة بعد أن فتحته. أعد تحميل الصفحة لرؤيته.",
  "Restored version {version}": "استعادة النسخة {version}",
  "Learnings from the week of {date}": "دروس مستفادة من أسبوع {date}",

  // services/brand-kit.ts
  "A scan of this client's website is already running": "فحص موقع هذا العميل جارٍ الآن",
  "The scan could not be started. Try again in a moment.":
    "تعذّر بدء الفحص. أعد المحاولة بعد لحظات.",
  "The scan has not finished yet": "لم ينتهِ الفحص بعد",
  "The scan failed, so there is nothing to apply": "لم يكتمل الفحص، فلا يوجد ما يمكن تطبيقه",
  "This proposal was already applied": "طُبِّق هذا المقترح من قبل",
  "This proposal was dismissed": "تم تجاهل هذا المقترح",
  "Not ready": "غير جاهز بعد",
  "Already applied": "طُبِّق من قبل",
  "Pick one of the logos the scan found": "اختر أحد الشعارات التي وجدها الفحص",
  "From the website scan": "من فحص الموقع",
  "The skill file changed while this was applied. Try again.":
    "تغيّر ملف المعرفة أثناء التطبيق. أعد المحاولة.",
  "This proposal just changed. Reload to see it.":
    "تغيّر هذا المقترح للتو. أعد تحميل الصفحة لرؤيته.",
  "The logo was left out: {reason}": "لم يُضَف الشعار: {reason}",
  "the picture is larger than 2 MB.": "حجم الصورة أكبر من 2 ميغابايت.",
  "it is not a PNG, JPEG or WebP picture (SVG is not accepted).":
    "ليس صورة PNG أو JPEG أو WebP \u200f(صيغة SVG غير مقبولة).",
  "it is not a PNG, JPEG or WebP picture.": "ليس صورة PNG أو JPEG أو WebP.",
  "it could not be copied from the site ({reason}).": "تعذّر نسخه من الموقع ({reason}).",
  "it could not be copied from the site.": "تعذّر نسخه من الموقع.",
  "it could not be copied.": "تعذّر نسخه.",
  "the file is not stored.": "الملف غير محفوظ لدينا.",
  "the file could not be found.": "لم نجد الملف.",

  // jobs/processors/brandkit-extract.ts
  "This client was archived, so its website was not read.": "أُرشف هذا العميل، فلم يُقرأ موقعه.",
  "The daily AI budget is used up. Try again tomorrow.":
    "استُهلكت حصة الذكاء الاصطناعي لهذا اليوم. أعد المحاولة غدًا.",
  "The assistant could not write a usable profile from this site. Try again, or write the skill file by hand.":
    "لم يتمكن المساعد من كتابة ملف تعريفي مناسب من هذا الموقع. أعد المحاولة، أو اكتب ملف المعرفة بنفسك.",
  "The scan could not be finished. Try again in a moment.":
    "تعذّر إكمال الفحص. أعد المحاولة بعد لحظات.",

  // lib/safe-fetch.ts: reading a client's website
  ...reasons({
    "That is not a web address.": "هذا ليس عنوان موقع.",
    "Only https addresses are read, not plain http.": "نقرأ عناوين https فقط، وليس http.",
    "Leave the username and password out of the address.":
      "احذف اسم المستخدم وكلمة المرور من العنوان.",
    "Only the standard https port is read.": "نقرأ المواقع على منفذ https المعتاد فقط.",
    "That address has no host.": "ينقص هذا العنوان اسم الموقع.",
    "That address points inside a private network, so it is not read.":
      "هذا العنوان داخل شبكة خاصة، لذلك لا نقرؤه.",
    "That address could not be found.": "لم نجد موقعًا على هذا العنوان.",
    "The site took too long to answer.": "تأخر الموقع كثيرًا في الرد.",
    "The site could not be reached.": "تعذّر الوصول إلى الموقع.",
    "The site redirected without saying where.": "حوّلنا الموقع دون أن يحدد إلى أين.",
    "The site redirected too many times.": "حوّلنا الموقع مرات كثيرة.",
    "The site redirected to an address that is not valid.": "حوّلنا الموقع إلى عنوان غير صالح.",
    "The site answered with status {status}.": "ردّ الموقع برمز الحالة {status}.",
    "The site sent no content type, which is not read.":
      "لم يحدد الموقع نوع محتواه، لذلك لم نقرأه.",
    "The site sent {type}, which is not read.":
      "أرسل الموقع محتوى من نوع {type}، وهو نوع لا نقرؤه.",
    "The page is too large to read.": "الصفحة أكبر من أن نقرأها.",
    "The connection to the site broke while reading it.": "انقطع الاتصال بالموقع أثناء قراءته.",
  }),

  // services/onboarding.ts
  "The client's material is being read right now": "تجري قراءة ملفات العميل الآن",
  "The run could not be started. Try again in a moment.": "تعذّر البدء. أعد المحاولة بعد لحظات.",
  "The material has not been read yet": "لم تُقرأ الملفات بعد",
  "The run failed, so there is nothing to accept": "لم تكتمل القراءة، فلا يوجد ما يمكن قبوله",
  "This proposal was already accepted": "قُبل هذا المقترح من قبل",
  "This proposal was set aside": "نُحّي هذا المقترح جانبًا",
  "This proposal has no question {ids}": "لا يحتوي هذا المقترح على السؤال {ids}",
  "Already accepted": "قُبل من قبل",
  "{field} was set by a person and is kept; onboarding does not write over it.":
    "«{field}» حدّده أحد أعضاء الفريق ويبقى كما هو، ولا يكتب الإعداد التلقائي فوقه.",
  "Pick the picture the proposal names as the logo": "اختر الصورة التي يسمّيها المقترح شعارًا",
  "From the client's files and website": "من ملفات العميل وموقعه",
  "The skill file changed while this was accepted. Try again.":
    "تغيّر ملف المعرفة أثناء القبول. أعد المحاولة.",

  // services/onboarding-model.ts: why a field is kept, and where a value comes from
  "Set by {name} on {date}": "حُدِّد في {date} من {name}",
  "Set by a teammate on {date}": "حدّده أحد أعضاء الفريق في {date}",
  "Changed by hand since {date}": "عُدِّل يدويًا بعد {date}",
  "your answer": "إجابتك",
  "discovery: {question}": "الاستكشاف: {question}",
  Onboarding: "الإعداد",

  // jobs/processors/onboarding-run.ts: what was read, file by file
  "This client was archived, so its material was not read.": "أُرشف هذا العميل، فلم تُقرأ ملفاته.",
  "The assistant could not write a usable profile from this material. Try again, or fill the profile by hand.":
    "لم يتمكن المساعد من كتابة ملف تعريفي مناسب من هذه الملفات. أعد المحاولة، أو املأ الملف بنفسك.",
  "The material could not be read. Try again in a moment.":
    "تعذّرت قراءة الملفات. أعد المحاولة بعد لحظات.",
  "The file is larger than {size} MB, so it was not read.":
    "حجم الملف أكبر من {size} ميغابايت، لذلك لم يُقرأ.",
  "The file could not be read.": "تعذّرت قراءة الملف.",
  "The site could not be read.": "تعذّرت قراءة الموقع.",
  "{headings} headings, {paragraphs} paragraphs, {colours} colours":
    "العناوين: {headings}، الفقرات: {paragraphs}، الألوان: {colours}",
  "{type} files are not read.": "الملفات من نوع {type} لا تُقرأ.",
  "Not transcribed: only footage and voice notes are written out as text.":
    "غير مفرَّغ: تُفرَّغ الخامات والملاحظات الصوتية فقط.",
  "The transcript is still being written; it is read when it lands.":
    "نص التفريغ قيد الكتابة، وسيُقرأ عند اكتماله.",
  "The transcript failed.": "تعذّر تفريغ النص.",
  "Sample text made without a transcription service, not what was said, so it isn't read.":
    "نص تجريبي كُتب دون خدمة تفريغ وليس ما قيل فعلًا، لذلك لا يُقرأ.",
  "The transcript is empty.": "نص التفريغ فارغ.",
  "Only the newest {count} files are read in one run.": {
    few: "تُقرأ أحدث {count} ملفات فقط في المرة الواحدة.",
    other: "تُقرأ أحدث {count} ملفًا فقط في المرة الواحدة.",
  },
  "Only the newest {count} pictures are shown to the model.": {
    few: "تُعرض أحدث {count} صور فقط على النموذج.",
    other: "تُعرض أحدث {count} صورة فقط على النموذج.",
  },
  "transcript, {words} words": "نص مفرَّغ، عدد الكلمات {words}",
  "transcript, {words} words (cut)": "نص مفرَّغ، عدد الكلمات {words} (مختصر)",
  "picture, {width}×{height}": "صورة، {width}×{height}",
  "No text was found in the file.": "لم نجد نصًا في الملف.",
  "The reading limit for one run was reached before this file.":
    "بلغنا حد القراءة في المرة الواحدة قبل الوصول إلى هذا الملف.",
  ...forEachOf(
    [
      ["page", "صفحة واحدة", "الصفحات"],
      ["slide", "شريحة واحدة", "الشرائح"],
      ["sheet", "ورقة واحدة", "الأوراق"],
    ],
    (word, one, many) => ({
      [`1 ${word}, {characters} characters`]: `${one}، عدد الأحرف {characters}`,
      [`1 ${word}, {characters} characters (cut)`]: `${one}، عدد الأحرف {characters} (مختصر)`,
      [`{count} ${word}s, {characters} characters`]: `عدد ${many} {count}، وعدد الأحرف {characters}`,
      [`{count} ${word}s, {characters} characters (cut)`]: `عدد ${many} {count}، وعدد الأحرف {characters} (مختصر)`,
    }),
  ),

  // services/onboarding-readers.ts
  "The file is not UTF-8; save the sheet as CSV UTF-8 and upload it again.":
    "الملف ليس بترميز UTF-8. احفظ الجدول بصيغة CSV UTF-8 وارفعه من جديد.",
  "The file is not a zip archive (Office files are).":
    "بنية الملف ليست صحيحة لملف Office، فربما كان تالفًا.",
  "Zip64 archives are not read.": "هذا النوع من الملفات المضغوطة (Zip64) لا يُقرأ.",
  "The zip archive is cut short.": "الملف المضغوط ناقص.",
  "The zip archive's directory is damaged.": "الملف المضغوط تالف.",
  "The zip entry {name} is damaged.": "الجزء {name} من الملف تالف.",
  "The zip entry {name} is too large to read.": "الجزء {name} من الملف أكبر من أن يُقرأ.",
  "The zip entry {name} could not be decompressed.": "تعذّر فك ضغط الجزء {name} من الملف.",
  "The zip entry {name} uses a compression that is not read.":
    "الجزء {name} من الملف مضغوط بطريقة لا نقرؤها.",
  "The file has no Word document inside it.": "لا يوجد مستند Word داخل الملف.",
  "The file has no slides inside it.": "لا توجد شرائح داخل الملف.",
  "The file has no worksheet inside it.": "لا توجد أوراق عمل داخل الملف.",
  "The file is not a PDF.": "الملف ليس PDF.",
  "The PDF is password-protected, so its text was not read.":
    "ملف PDF محمي بكلمة مرور، لذلك لم يُقرأ نصه.",
  "No pages were found in the PDF.": "لم نجد صفحات في ملف PDF.",
  "The PDF's pages use a compression that is not read.": "صفحات ملف PDF مضغوطة بطريقة لا نقرؤها.",
  "No text was found in the PDF (a scan, or pictures only).":
    "لم نجد نصًا في ملف PDF (ممسوح ضوئيًا أو صور فقط).",

  // providers/storage/local-copy.ts
  "The stored file could not be found": "لم نجد الملف المحفوظ",
  "The stored file is larger than the {weight} limit":
    "الملف المحفوظ أكبر من الحد المسموح ({weight})",
  "Fetching the stored file took longer than {time}": "استغرق جلب الملف المحفوظ أكثر من {time}",
  "The stored file could not be fetched ({status})": "تعذّر جلب الملف المحفوظ ({status})",
};

/** services: campaigns, conversations, pictures and logos asked for in the chat. */
const chatErrors: Dictionary = {
  // services/campaigns.ts, services/task-graphs.ts, orchestrator/graph.ts
  "The campaign is archived": "الحملة مؤرشفة",
  "The change request is too long": "طلب التعديل طويل جدًا",
  "A change to the plan can be up to {most} characters; this one has {length}.": {
    by: "most",
    few: "الحد الأقصى لطلب تعديل الخطة {most} أحرف، وطول هذا الطلب {length}.",
    many: "الحد الأقصى لطلب تعديل الخطة {most} حرفًا، وطول هذا الطلب {length}.",
    other: "الحد الأقصى لطلب تعديل الخطة {most} حرف، وطول هذا الطلب {length}.",
  },
  "A revised plan is already being drafted": "هناك خطة معدَّلة قيد الكتابة الآن",
  ...forEachOf(
    [
      ["APPROVED", "تمت الموافقة عليها"],
      ["SUPERSEDED", "حلّت محلها نسخة أحدث"],
      ["REJECTED", "مرفوضة"],
      ["COMPLETED", "مكتملة"],
    ],
    (status, arabic) => ({
      [`Only a proposed plan can be approved; this one is ${status}`]: `لا يمكن الموافقة إلا على خطة مقترحة، وهذه الخطة ${arabic}`,
      [`Only a proposed plan can be changed; this one is ${status}`]: `لا يمكن تعديل إلا خطة مقترحة، وهذه الخطة ${arabic}`,
    }),
  ),

  // services/read-message.ts, routes/conversations.ts
  "The request couldn't be improved just now. Send it as it is, or try again.":
    "تعذّر تحسين الطلب الآن. أرسله كما هو، أو أعد المحاولة.",
  "The team has used up today's AI allowance, so the request can't be improved now. Send it as it is.":
    "استهلك الفريق حصة الذكاء الاصطناعي لهذا اليوم، فلا يمكن تحسين الطلب الآن. أرسله كما هو.",
  "You've improved a lot of requests this hour. Try again in {seconds}s.": {
    by: "seconds",
    one: "حسّنت طلبات كثيرة خلال هذه الساعة. أعد المحاولة بعد ثانية واحدة.",
    two: "حسّنت طلبات كثيرة خلال هذه الساعة. أعد المحاولة بعد ثانيتين.",
    few: "حسّنت طلبات كثيرة خلال هذه الساعة. أعد المحاولة بعد {seconds} ثوانٍ.",
    other: "حسّنت طلبات كثيرة خلال هذه الساعة. أعد المحاولة بعد {seconds} ثانية.",
  },

  // services/conversations.ts
  "New conversation": "محادثة جديدة",
  "New campaign": "حملة جديدة",
  "That picture has a newer version. Ask for the change on the newest one.":
    "لهذه الصورة نسخة أحدث. اطلب التعديل على أحدث نسخة.",
  "The last picture here is still being made. Wait for it to finish.":
    "آخر صورة هنا ما زالت قيد التوليد. انتظر حتى تنتهي.",
  "You already have {count} pictures being made. Wait for one to finish.": {
    two: "لديك صورتان قيد التوليد. انتظر حتى تنتهي إحداهما.",
    few: "لديك {count} صور قيد التوليد. انتظر حتى تنتهي إحداها.",
    other: "لديك {count} صورة قيد التوليد. انتظر حتى تنتهي إحداها.",
  },
  "You've asked for {count} pictures this hour. Please try again in a while.":
    "طلبت {count} صورة خلال هذه الساعة. أعد المحاولة بعد قليل.",
  "This picture has had {count} versions. Ask for a new picture instead.": {
    few: "وصلت هذه الصورة إلى {count} نسخ. اطلب صورة جديدة بدلًا منها.",
    other: "وصلت هذه الصورة إلى {count} نسخة. اطلب صورة جديدة بدلًا منها.",
  },
  "This picture's description has grown too long to change again. Ask for a new picture instead.":
    "أصبح وصف هذه الصورة أطول من أن يُعدَّل مجددًا. اطلب صورة جديدة بدلًا منها.",
  "Describe the picture in under {count} characters.": {
    few: "صف الصورة في أقل من {count} أحرف.",
    many: "صف الصورة في أقل من {count} حرفًا.",
    other: "صف الصورة في أقل من {count} حرف.",
  },
  "A campaign gets planned before anything is made, so it has its own conversation.":
    "الحملة تُخطَّط قبل تنفيذ أي شيء، لذلك لها محادثتها الخاصة.",
  "The client is archived": "العميل مؤرشف",
  "This conversation belongs to a campaign": "هذه المحادثة تابعة لحملة",
  "You already answered this.": "أجبت عن هذا من قبل.",

  // services/logos.ts, orchestrator/logo.ts, orchestrator/quick-image.ts
  "You've made {count} sets of logo ideas this hour. Please try again in a while.":
    "طلبت {count} مجموعة من أفكار الشعار خلال هذه الساعة. أعد المحاولة بعد قليل.",
  "You already have logos being made, so wait for those to finish first.":
    "لديك شعارات قيد التنفيذ، فانتظر حتى تنتهي أولًا.",
  "This one got lost on the way. Please try again.": "ضاع هذا الطلب في الطريق. أعد المحاولة.",
  "Something went wrong while thinking up the ideas. Please try again.":
    "حدث خطأ أثناء ابتكار الأفكار. أعد المحاولة.",
  "The team has used up today's AI allowance, so no ideas were made. It resets at midnight UTC.":
    "استهلك الفريق حصة الذكاء الاصطناعي لهذا اليوم، فلم تُبتكر أفكار. تتجدد الحصة عند منتصف الليل بتوقيت UTC.",
  "The image service is out of credit, so this logo wasn't drawn. Someone needs to top it up.":
    "نفد رصيد خدمة الصور، فلم يُرسم هذا الشعار. يجب أن يشحن أحد الرصيد.",
  "The image service refused to draw this one. Try again, or change the wording.":
    "رفضت خدمة الصور رسم هذا الشعار. أعد المحاولة، أو غيّر الصياغة.",
  "The image service couldn't draw this one. Please try again.":
    "لم تتمكن خدمة الصور من رسم هذا الشعار. أعد المحاولة.",
  "The image service took too long with this one. Please try again.":
    "تأخرت خدمة الصور كثيرًا في هذا الطلب. أعد المحاولة.",
  "The team has used up today's AI allowance, so this picture wasn't made. It resets at midnight UTC.":
    "استهلك الفريق حصة الذكاء الاصطناعي لهذا اليوم، فلم تُنفَّذ هذه الصورة. تتجدد الحصة عند منتصف الليل بتوقيت UTC.",
  "The image service is out of credit, so this picture wasn't made. Someone needs to top it up.":
    "نفد رصيد خدمة الصور، فلم تُنفَّذ هذه الصورة. يجب أن يشحن أحد الرصيد.",
  "The image service refused to make this one. Try again, or change the wording.":
    "رفضت خدمة الصور تنفيذ هذه الصورة. أعد المحاولة، أو غيّر الصياغة.",
  "The image service couldn't make this one. Please try again.":
    "لم تتمكن خدمة الصور من تنفيذ هذه الصورة. أعد المحاولة.",
  "The client was archived, so this picture wasn't made.": "أُرشف العميل، فلم تُنفَّذ هذه الصورة.",

  // services/agent-tasks.ts, orchestrator/visuals.ts
  ...forEachOf(
    [
      ["PENDING", "لم تبدأ بعد"],
      ["QUEUED", "في الانتظار"],
      ["RUNNING", "قيد التنفيذ"],
      ["WAITING", "بانتظار التوليد"],
      ["BLOCKED_BUDGET", "بانتظار حصة التوكن"],
      ["SUCCEEDED", "مكتملة"],
      ["CANCELLED", "ملغاة"],
    ],
    (status, arabic) => ({
      [`Only an escalated or failed task can be resolved; this one is ${status}`]: `لا يمكن التعامل إلا مع مهمة متوقفة تحتاج إلى تدخّل، وهذه المهمة ${arabic}`,
    }),
  ),
  "This task has no takes to accept; retry it instead":
    "لا توجد محاولات لقبولها في هذه المهمة. أعد تشغيلها بدلًا من ذلك",
  "The task was resolved by someone else meanwhile": "تعامل شخص آخر مع المهمة في هذه الأثناء",
  "{shot} has no reviewed take to keep": "لا توجد للّقطة {shot} محاولة تمت مراجعتها للاحتفاظ بها",
  "{shot} has no finished take to accept; retry the task instead":
    "لا توجد للّقطة {shot} محاولة مكتملة لقبولها. أعد تشغيل المهمة بدلًا من ذلك",
  "A shot": "لقطة",
  "a shot": "لقطة",
  "the shot": "اللقطة",
};

/** services: posts, their approvals, their pictures and their cuts. */
const postErrors: Dictionary = {
  // services/posts.ts
  "A published post can't be edited": "لا يمكن تعديل منشور تم نشره",
  "A failed post can't be edited; retry its failed publish or cancel it from the calendar first":
    "لا يمكن تعديل منشور تعذّر نشره. أعد محاولة نشره أو ألغِه من التقويم أولًا",
  "An agent is working on this post right now; edit it once it's done":
    "يعمل أحد الوكلاء على هذا المنشور الآن. عدّله بعد أن ينتهي",
  "The agents haven't finished this post yet; edit it once it's in approval":
    "لم ينتهِ الوكلاء من هذا المنشور بعد. عدّله عندما يصل إلى الموافقة",
  "The copy uses banned words": "يحتوي النص على كلمات محظورة",
  "The copy doesn't fit this {type} post. {problem}": "النص لا يناسب هذا المنشور. {problem}",
  "The copy doesn't fit this {type} post. {problem} (and {count} more)": {
    one: "النص لا يناسب هذا المنشور. {problem} (وملاحظة أخرى)",
    two: "النص لا يناسب هذا المنشور. {problem} (وملاحظتان أخريان)",
    other: "النص لا يناسب هذا المنشور. {problem} (وملاحظات أخرى: {count})",
  },
  "This edit adds or drops a scene or slide, and the post isn't part of a plan the Visual Director can re-shoot; keep the same scenes and slides":
    "هذا التعديل يضيف مشهدًا أو شريحة أو يحذفها، والمنشور ليس ضمن خطة يستطيع المخرج البصري إعادة تصويرها. أبقِ المشاهد والشرائح كما هي",

  // services/cut.ts, services/cut-versions.ts
  "The order doesn't name every scene once": "يجب أن يضم الترتيب كل مشهد مرة واحدة",
  "The post has {count} scenes; the order lists each of their indexes exactly once.":
    "عدد مشاهد المنشور {count}، ويجب أن يضم الترتيب كلًا منها مرة واحدة.",
  "The post has {count} slides; the order lists each of their indexes exactly once.":
    "عدد شرائح المنشور {count}، ويجب أن يضم الترتيب كلًا منها مرة واحدة.",
  "The Adapter hasn't cut the {platform} version yet; the Studio can edit it once it has":
    "لم يجهّز منسّق المنصات نسخة {platform} بعد. يمكن تعديلها في الاستوديو عندما تجهز",
  "The team's cut": "نسخة الوكلاء",
  "A reel is saved with its design": "لا يُحفظ الريل إلا مع تصميمه",
  "Send the composition spec with a reel's cut.": "أرسل تصميم الريل مع نسخته.",
  "The design can't be saved. {problem}": "تعذّر حفظ التصميم. {problem}",
  "The design can't be saved. {problem} (and {count} more)": {
    one: "تعذّر حفظ التصميم. {problem} (وملاحظة أخرى)",
    two: "تعذّر حفظ التصميم. {problem} (وملاحظتان أخريان)",
    other: "تعذّر حفظ التصميم. {problem} (وملاحظات أخرى: {count})",
  },
  "This edit adds or drops a scene or slide; keep the same scenes and slides, or ask the team for a revision":
    "هذا التعديل يضيف مشهدًا أو شريحة أو يحذفها. أبقِ المشاهد والشرائح كما هي، أو اطلب تعديلًا من الفريق",
  "The post has no rendered take to cut from yet":
    "لا توجد للمنشور محاولة جاهزة لتجهيز النسخ منها بعد",
  "No platform of this post takes its type, so there is nothing to cut":
    "لا تقبل أي من منصات هذا المنشور نوعه، فلا توجد نسخ لتجهيزها",
  "The layout can't be saved. {problem}": "تعذّر حفظ التنسيق. {problem}",
  "The layout can't be saved. {problem} (and {count} more)": {
    one: "تعذّر حفظ التنسيق. {problem} (وملاحظة أخرى)",
    two: "تعذّر حفظ التنسيق. {problem} (وملاحظتان أخريان)",
    other: "تعذّر حفظ التنسيق. {problem} (وملاحظات أخرى: {count})",
  },
  "The post has no copy to restore into": "لا يوجد نص للمنشور تُستعاد إليه النسخة",
  "Saved from the Studio": "حُفظت من الاستوديو",

  // scripts/import-client: posts made elsewhere and brought in
  "The finished video, imported as delivered.": "الفيديو النهائي، أُضيف كما سُلِّم.",
  "Imported: {file}": "ملف مستورد: {file}",
  "Imported from the delivery manifest": "مستورد من ملفات التسليم",

  // services/approvals.ts
  "This post still has placeholder visuals. Ask for another take of each shot before approving it.":
    "ما زال في هذا المنشور صور مؤقتة. اطلب محاولة أخرى لكل لقطة قبل الموافقة عليه.",
  "This approval round is no longer pending": "لم تعد جولة الموافقة هذه مفتوحة",
  "This approval round's chain has no current step": "لا توجد خطوة حالية في جولة الموافقة هذه",
  "You're not an approver for the current step of this post's chain":
    "لست من الموافقين في الخطوة الحالية لهذا المنشور",
  "You already decided this step": "سجّلت قرارك في هذه الخطوة من قبل",
  "Requesting changes needs the feedback and a target (copy, visual or both)":
    "لطلب التعديلات اكتب ملاحظتك وحدّد ما الذي يجب تعديله: النص أو العمل البصري أو كلاهما",

  // services/assets.ts
  "Only the Visual Director's shots can be regenerated":
    "لا يمكن إعادة توليد إلا لقطات المخرج البصري",
  "This take isn't attached to a post, so the Visual Director has no context to regenerate it from":
    "هذه المحاولة غير مرتبطة بمنشور، فلا يملك المخرج البصري ما يعيد توليدها منه",
  "This post's visuals can't change any more": "لم يعد ممكنًا تغيير صور هذا المنشور",
  "The post has no copy yet; regenerate once the Copywriter has drafted it":
    "لا يوجد نص للمنشور بعد. أعد التوليد عندما يكتبه كاتب المحتوى",
  "This take's scene or slide is no longer in the post's copy; regenerate one of the post's current takes":
    "مشهد هذه المحاولة أو شريحتها لم يعد في نص المنشور. أعد توليد إحدى محاولات المنشور الحالية",
  "An agent is working on this post right now; regenerate once it's done":
    "يعمل أحد الوكلاء على هذا المنشور الآن. أعد التوليد بعد أن ينتهي",
  "A task of this post is waiting on a human; accept the best take or retry it first":
    "تنتظر إحدى مهام هذا المنشور قرار شخص. اقبل أفضل محاولة أو أعد تشغيل المهمة أولًا",
  "A take of this shot is still rendering or under review; try again once it's done":
    "هناك محاولة لهذه اللقطة قيد التوليد أو المراجعة. أعد المحاولة بعد أن تنتهي",
  "The agents haven't finished this post yet; regenerate once it's in approval":
    "لم ينتهِ الوكلاء من هذا المنشور بعد. أعد التوليد عندما يصل إلى الموافقة",
  "its shot": "لقطته",
  ...forEachOf(
    [
      ["scene", "لهذا المشهد"],
      ["slide", "لهذه الشريحة"],
      ["shot", "لهذه اللقطة"],
    ],
    (word, arabic) => ({
      [`The post shows another take of this ${word} now ({shot} v{version}); regenerate that one instead`]: `يعرض المنشور الآن محاولة أخرى ${arabic} ({shot}، النسخة {version}). أعد توليدها هي`,
    }),
  ),

  // services/clips.ts, jobs/processors/clips-pick.ts, jobs/processors/clip-render.ts
  "Only footage can be cut into clips": "لا يمكن استخراج مقاطع إلا من الخامات",
  "The file isn't stored yet": "لم يُحفظ الملف بعد",
  "Clips are found from the transcript, which isn't ready yet":
    "تُستخرج المقاطع من نص التفريغ، وهو غير جاهز بعد",
  "This recording is shorter than the {count} seconds a clip needs": {
    few: "هذا التسجيل أقصر من اللازم: يحتاج المقطع إلى {count} ثوانٍ على الأقل",
    other: "هذا التسجيل أقصر من اللازم: يحتاج المقطع إلى {count} ثانية على الأقل",
  },
  "No clips found in this footage": "لم نجد مقاطع مناسبة في هذه الخامات",
  "Clips are already being looked for in this footage": "البحث عن مقاطع في هذه الخامات جارٍ الآن",
  "This clip is being rendered; wait for it to finish": "هذا المقطع قيد التوليد. انتظر حتى ينتهي",
  "Bring this clip back before changing it": "أعد هذا المقطع قبل تعديله",
  "The transcript isn't ready, so the clip can't be trimmed":
    "نص التفريغ غير جاهز، فلا يمكن قص المقطع",
  "This clip is already rendered": "تم توليد هذا المقطع من قبل",
  "Keep at least one clip first, then render": "احتفظ بمقطع واحد على الأقل أولًا، ثم ابدأ التوليد",
  "Today's AI budget is used up. Try again tomorrow.":
    "استُهلكت حصة الذكاء الاصطناعي لهذا اليوم. أعد المحاولة غدًا.",
  "The picker couldn't find stretches that fit the rules. Try again, or trim the footage.":
    "لم نجد أجزاء تصلح مقاطع حسب القواعد. أعد المحاولة، أو قصّ الخامات.",
  "Clips couldn't be picked right now. Try again in a moment.":
    "تعذّر اختيار المقاطع الآن. أعد المحاولة بعد لحظات.",
  "The footage this clip comes from isn't available any more.":
    "الخامات التي أُخذ منها هذا المقطع لم تعد متاحة.",
  "The transcript this clip's captions come from isn't available any more.":
    "نص التفريغ الذي تُؤخذ منه كتابة هذا المقطع لم يعد متاحًا.",
  "The clip could not be rendered. Try again in a moment.":
    "تعذّر توليد المقطع. أعد المحاولة بعد لحظات.",
  "This server has no video engine (ffmpeg), so clips can't be rendered yet. Ask whoever runs the server to set FFMPEG_PATH.":
    "لا يوجد محرّك فيديو (ffmpeg) على هذا الخادم، فلا يمكن توليد المقاطع بعد. اطلب ممن يدير الخادم ضبط FFMPEG_PATH.",
  ...reasons({
    "The clip has to end after it starts.": "يجب أن ينتهي المقطع بعد بدايته.",
    "The footage is {length} s long; the clip can't run past it.": {
      by: "length",
      few: "طول الخامات {length} ثوانٍ، ولا يمكن أن يتجاوزها المقطع.",
      other: "طول الخامات {length} ثانية، ولا يمكن أن يتجاوزها المقطع.",
    },
    "A clip needs at least {count} seconds.": {
      few: "يجب ألا يقل المقطع عن {count} ثوانٍ.",
      other: "يجب ألا يقل المقطع عن {count} ثانية.",
    },
    "A clip can be at most {count} seconds.": {
      few: "أقصى طول للمقطع {count} ثوانٍ.",
      other: "أقصى طول للمقطع {count} ثانية.",
    },
    "That overlaps another clip of this footage.": "يتداخل هذا مع مقطع آخر من الخامات نفسها.",
  }),

  // services/clip-posts.ts
  "This campaign already has as many posts as it can hold": "بلغت هذه الحملة أقصى عدد من المنشورات",
  "This clip already has a post": "لهذا المقطع منشور من قبل",
  "Render the clip first: only a finished clip can become a post":
    "ولّد المقطع أولًا: لا يصبح منشورًا إلا مقطع مكتمل",
  "This campaign has no approved plan yet. Choose a campaign that is in production.":
    "لا توجد لهذه الحملة خطة تمت الموافقة عليها بعد. اختر حملة قيد الإنتاج.",
  "This campaign has no approved plan yet": "لا توجد لهذه الحملة خطة تمت الموافقة عليها بعد",
  "{platform} isn't one of this client's platforms": "{platform} ليس ضمن منصات هذا العميل",
  "{platform} can't take a video": "لا يمكن نشر فيديو على {platform}",
  "The clip's file isn't stored any more. Render the clip again, then try once more.":
    "لم يعد ملف المقطع محفوظًا. ولّد المقطع من جديد، ثم أعد المحاولة.",
  "The clip changed while the post was being made. Try again.":
    "تغيّر المقطع أثناء إنشاء المنشور. أعد المحاولة.",

  // services/brainstorm.ts
  "Wait until the recording has finished uploading.": "انتظر حتى يكتمل رفع التسجيل.",
  "A note needs some text.": "اكتب نصًا للملاحظة.",
};

/** services: files sent by the team, and what is said in them. */
const uploadErrors: Dictionary = {
  "Only footage and voice notes are transcribed": "تُفرَّغ الخامات والملاحظات الصوتية فقط",
  "This is already being transcribed": "تفريغ هذا الملف جارٍ الآن",
  "You already have {count} uploads in progress. Let some finish, or cancel them, before starting another.":
    {
      two: "لديك ملفان قيد الرفع. انتظر حتى ينتهي أحدهما أو ألغِه قبل بدء ملف آخر.",
      few: "لديك {count} ملفات قيد الرفع. انتظر حتى ينتهي بعضها أو ألغِه قبل بدء ملف آخر.",
      other: "لديك {count} ملفًا قيد الرفع. انتظر حتى ينتهي بعضها أو ألغِه قبل بدء ملف آخر.",
    },
  "Your uploads in progress add up to {weight} already (the most is {allowed}). Let some finish, or cancel them, before starting a larger one.":
    "مجموع ملفاتك قيد الرفع الآن {weight}، والحد الأقصى {allowed}. انتظر حتى ينتهي بعضها أو ألغِه قبل رفع ملف أكبر.",
  "Send the size of the file with it": "أرسل حجم الملف معه",
  "Say which client, kind, file name and type this upload is":
    "حدّد العميل ونوع الملف واسمه وصيغته",
  "That client is archived": "هذا العميل مؤرشف",
  "Campaign not found for this client": "لم نجد هذه الحملة لدى هذا العميل",
  "The transcript could not be queued. Ask for it again in a moment.":
    "تعذّر بدء تفريغ النص. اطلبه من جديد بعد لحظات.",
  "The file arrived but could not be stored. Upload it again.":
    "وصل الملف لكن تعذّر حفظه. ارفعه من جديد.",
  "Cancelled before it finished": "أُلغي قبل أن يكتمل",
  "The upload was never finished": "لم يكتمل الرفع",

  // jobs/processors/upload-transcribe.ts, packages/providers/src/transcription
  "The transcript could not be made. Try again in a moment.":
    "تعذّر تفريغ النص. أعد المحاولة بعد لحظات.",
  "The transcription service could not be reached: {reason}":
    "تعذّر الوصول إلى خدمة التفريغ: {reason}",
  "The transcription service answered {status}": "ردّت خدمة التفريغ برمز الخطأ {status}",
  "The transcription service sent an answer this app can't read":
    "أرسلت خدمة التفريغ ردًا لا يمكن قراءته",
  "This recording is too large for the transcription service, and FFMPEG_PATH isn't set to shrink it":
    "هذا التسجيل أكبر مما تقبله خدمة التفريغ، ولا يمكن تصغيره لأن FFMPEG_PATH غير مضبوط",
  "Transcribing video needs ffmpeg to take out its sound: set FFMPEG_PATH":
    "تفريغ الفيديو يحتاج إلى ffmpeg لاستخراج الصوت: يجب ضبط FFMPEG_PATH",
  "Even as audio only, this recording is too long for the transcription service to take in one go":
    "هذا التسجيل أطول مما تقبله خدمة التفريغ في مرة واحدة، حتى كصوت فقط",
  "This file is empty.": "هذا الملف فارغ.",
  "This file is a playlist or a script, not audio or video, so it was not opened.":
    "هذا الملف قائمة تشغيل أو نص برمجي، وليس صوتًا أو فيديو، لذلك لم يُفتح.",
  "This file is plain text, not audio or video, so it was not opened.":
    "هذا الملف نص عادي، وليس صوتًا أو فيديو، لذلك لم يُفتح.",
};

/** services/design.ts, services/design-artifacts.ts, design/media-check.ts: the Design workspace. */
const designErrors: Dictionary = {
  "The design workspace is not set up on this server": "مساحة التصميم غير مُعدّة على هذا الخادم",
  "Open the client's project before designing for it": "افتح مشروع العميل قبل التصميم له",
  "The design workspace is not answering. Try again in a moment.":
    "مساحة التصميم لا تستجيب. أعد المحاولة بعد لحظات.",
  "The design workspace is not running. Try again in a moment.":
    "مساحة التصميم متوقفة. أعد المحاولة بعد لحظات.",
  "Open the Design workspace for this client first": "افتح مساحة التصميم لهذا العميل أولًا",
  "It's empty.": "الملف فارغ.",
  ...forEachOf(
    [
      ["picture", "للصورة"],
      ["video", "للفيديو"],
      ["file", "للملف"],
    ],
    (word, arabic) => ({
      [`It's larger than {size} MB, the most ENMO takes for a ${word}.`]: `حجمه أكبر من {size} ميغابايت، وهو الحد الأقصى ${arabic}.`,
    }),
  ),
  "The file changed while it was being brought in. Try again.":
    "تغيّر الملف أثناء استيراده. أعد المحاولة.",
  "Bringing it in took too long. Try again.": "استغرق الاستيراد وقتًا طويلًا. أعد المحاولة.",
  "Bringing it in stopped before it finished. Bring it in again.":
    "توقّف الاستيراد قبل اكتماله. أعد استيراد الملف.",
  "It's still being brought in": "ما زال قيد الاستيراد",
  "It's in use as an asset version, so it stays in that version's history":
    "مستخدم كنسخة من عمل بصري، لذلك يبقى في سجل نسخه",
  "Only a post's shots and conversation pictures can take a design":
    "لا يمكن استخدام التصميم إلا مع لقطات المنشورات وصور المحادثات",
  "v{version} isn't the current version any more. Choose again.":
    "لم تعد النسخة {version} هي الحالية. اختر من جديد.",
  "That's a picture: a video can only replace a video": "هذه صورة، ولا يحل الفيديو إلا محل فيديو",
  "That's a video: a picture can only replace a picture": "هذا فيديو، ولا تحل الصورة إلا محل صورة",
  "This take isn't one of a post's shots": "هذه المحاولة ليست من لقطات منشور",
  "The post has no copy yet": "لا يوجد نص للمنشور بعد",
  "This take's scene or slide is no longer in the post's copy":
    "مشهد هذه المحاولة أو شريحتها لم يعد في نص المنشور",
  "The design is {pixels}; this shot is {aspect}. Make it {same} in Design and bring it in again.":
    "مقاس التصميم {pixels}، ونسبة هذه اللقطة {aspect}. اجعله {same} في مساحة التصميم وأعد استيراده.",
  "An agent is working on this post right now; use the design once it's done":
    "يعمل أحد الوكلاء على هذا المنشور الآن. استخدم التصميم بعد أن ينتهي",
  "A task of this post is waiting on a person; deal with it first":
    "تنتظر إحدى مهام هذا المنشور قرار شخص. تعامل معها أولًا",
  "The post shows another take of this shot now ({shot} v{version}); use the design on that one":
    "يعرض المنشور الآن محاولة أخرى لهذه اللقطة ({shot}، النسخة {version}). استخدم التصميم معها هي",
  "The agents haven't finished this post yet; use the design once it's in approval":
    "لم ينتهِ الوكلاء من هذا المنشور بعد. استخدم التصميم عندما يصل إلى الموافقة",
  "It's already in use. Bring the file in again to use it once more.":
    "مستخدم من قبل. أعد استيراد الملف لاستخدامه مرة أخرى.",
  "This draft can't be used any more": "لم يعد ممكنًا استخدام هذه المسودة",
  "Only pictures and videos can be used as assets; this stays a Design file":
    "لا تُستخدم في المنشورات إلا الصور والفيديو، ويبقى هذا ملف تصميم",
  "The draft's file is gone. Bring it in again.": "لم يعد ملف المسودة موجودًا. أعد استيراده.",
  "A change to this picture is still being made; try again once it's done":
    "هناك تعديل على هذه الصورة قيد التنفيذ. أعد المحاولة بعد أن ينتهي",
  "Someone used or set aside this draft a moment ago": "استخدم أحد هذه المسودة أو نحّاها قبل لحظات",
  "Made in OpenDesign: {path}": "صُنع في OpenDesign: {path}",
  "It isn't a picture ENMO can read. Export it as PNG, JPEG or WebP.":
    "لا يمكن قراءة هذه الصورة. صدّرها بصيغة PNG أو JPEG أو WebP.",
  "Only PNG, JPEG and WebP pictures can be used. Export it as one.":
    "الصور المقبولة هي PNG وJPEG وWebP فقط. صدّرها بإحداها.",
  "Moving pictures can't be used. Export a still.":
    "لا يمكن استخدام الصور المتحركة. صدّر صورة ثابتة.",
  "The picture has no size.": "لا مقاس لهذه الصورة.",
  "The picture is stored on its side and turned upright by a flag. Export it again so it is upright.":
    "الصورة محفوظة على جانبها وتُدار عند العرض فقط. صدّرها من جديد باتجاهها الصحيح.",
  "The picture has too many pixels. Export it smaller.":
    "دقة الصورة أعلى من اللازم. صدّرها بمقاس أصغر.",
  "The picture is damaged or cut off. Export it again.": "الصورة تالفة أو ناقصة. صدّرها من جديد.",
  "It isn't a video ENMO can read. Export it as MP4.":
    "لا يمكن قراءة هذا الفيديو. صدّره بصيغة MP4.",
  "The video's header is too large to read.": "بيانات الفيديو أكبر من أن تُقرأ.",
  "The file has no picture track. Export it as a video.": "لا توجد صورة في الملف. صدّره كفيديو.",
  "The video has no length.": "لا مدة لهذا الفيديو.",
  "The video is longer than 15 minutes.": "الفيديو أطول من 15 دقيقة.",
};

/** services/publishing.ts, services/schedule-plan.ts: the calendar and the publishing plan. */
const scheduleErrors: Dictionary = {
  ...forEachOf(
    [
      ["is scheduled", "مجدول"],
      ["is queued to publish", "في انتظار النشر"],
      ["is publishing right now", "قيد النشر الآن"],
      ["is already published", "تم نشره"],
      ["failed", "تعذّر نشره"],
      ["was cancelled", "ملغى"],
    ],
    (status, arabic) => ({
      [`This {platform} job ${status}, so it can't be moved`]: `منشور {platform} هذا ${arabic}، فلا يمكن نقله`,
      [`This {platform} job ${status}, so it can't be retried`]: `منشور {platform} هذا ${arabic}، فلا يمكن إعادة محاولة نشره`,
      [`This {platform} job ${status}, so it can't be cancelled`]: `منشور {platform} هذا ${arabic}، فلا يمكن إلغاؤه`,
    }),
  ),
  "This {platform} job is retrying a publish that already reached {same}, so it can't be cancelled until that settles":
    "تجري إعادة محاولة نشرٍ وصل إلى {platform} من قبل، فلا يمكن إلغاؤه حتى تتضح النتيجة",
  "{date} has already passed for this client (it is {today} in {zone}); pick today or a later day":
    "انقضى {date} بتوقيت هذا العميل (اليوم {today} في {zone}). اختر اليوم أو يومًا لاحقًا",
  ...forEachOf(
    [
      ["client", "العميل مؤرشف"],
      ["campaign", "الحملة مؤرشفة"],
    ],
    (what, arabic) => ({
      [`The ${what} is archived, so nothing of it publishes any more`]: `${arabic}، فلا يُنشر منه شيء بعد الآن`,
    }),
  ),
  "This client approves each post before it is scheduled, and hasn't approved this one yet":
    "يوافق هذا العميل على كل منشور قبل جدولته، ولم يوافق على هذا المنشور بعد",
  "This post isn't going to {platform}": "هذا المنشور غير مخصص للنشر على {platform}",
  "It can't go out on {platform}: {problem}": "لا يمكن نشره على {platform}: {problem}",
  "The Publisher hasn't prepared this post for {platform} yet; try again in a minute":
    "لم يجهّز مسؤول النشر هذا المنشور للنشر على {platform} بعد. أعد المحاولة بعد دقيقة",
  "This post is already scheduled on {platform}; move that job instead":
    "هذا المنشور مجدول على {platform} من قبل. غيّر موعده بدلًا من ذلك",
  "This post is already scheduled on {platform}; move it on the calendar instead":
    "هذا المنشور مجدول على {platform} من قبل. غيّر موعده في التقويم بدلًا من ذلك",
  "{date} has no free {platform} slot left for this client ({zone}); pick another day":
    "لا يوجد موعد متاح على {platform} لهذا العميل في {date} \u200f({zone}). اختر يومًا آخر",
  "Several {platform} accounts are connected to this client and none is chosen to publish through; choose one in the client's accounts first":
    "لهذا العميل أكثر من حساب على {platform} ولم يُختر أيها للنشر. اختر واحدًا من حسابات العميل أولًا",
  "The post went back to approval after this job failed; it gets scheduled again once it's approved":
    "عاد المنشور إلى الموافقة بعد تعذّر نشره، وسيُجدول من جديد عند الموافقة عليه",
  "This time was set aside ({reason}); approve the newest one":
    "نُحّي هذا الوقت جانبًا ({reason}). وافق على أحدث وقت",
  "This time was set aside for a newer one; approve that one":
    "حلّ وقت أحدث محل هذا الوقت. وافق على الأحدث",
  "This time was set aside for a newer one; change that one":
    "حلّ وقت أحدث محل هذا الوقت. غيّر الأحدث",
  "The post changed after this time was suggested, so it was set aside. A new time is suggested once the post is approved again.":
    "تغيّر المنشور بعد اقتراح هذا الوقت، فنُحّي جانبًا. سيُقترح وقت جديد عند الموافقة على المنشور مجددًا.",
  "Something went wrong on our side, so this time wasn't approved and nothing was scheduled for it. Try again.":
    "حدث خطأ من جهتنا، فلم تُسجَّل الموافقة على هذا الوقت ولم يُجدول له شيء. أعد المحاولة.",
  "This time is already approved; move the scheduled post on the calendar instead":
    "تمت الموافقة على هذا الوقت من قبل. غيّر موعد المنشور من التقويم بدلًا من ذلك",
  "{day} {date} {month} {time} ({zone}) is too soon or has passed; change it to a later time":
    "{day} {date} {month} {time} \u200f({zone}) قريب جدًا أو انقضى. غيّره إلى وقت لاحق",
  "{date} {time} ({zone}) is too soon or has passed; pick a later time":
    "{date} {time} \u200f({zone}) قريب جدًا أو انقضى. اختر وقتًا لاحقًا",
  "{date} {time} doesn't exist in {zone} (the clocks change then); pick another time":
    "لا وجود للوقت {date} {time} في {zone} بسبب تغيير الساعة. اختر وقتًا آخر",
  "Another of {client}'s {platform} posts is scheduled too close to {day} {date} {month} {time}; change the time":
    "هناك منشور آخر لحساب {client} على {platform} في موعد قريب جدًا من {day} {date} {month} {time}. غيّر الوقت",
  "Another of {client}'s {platform} posts is too close to {date} {time}: posts on one platform go out at least {hours} hours apart, {most} a day at most; pick another time":
    "هناك منشور آخر لحساب {client} على {platform} قريب جدًا من {date} {time}. يفصل بين منشورات المنصة الواحدة {hours} ساعات على الأقل، وبحد أقصى {most} في اليوم. اختر وقتًا آخر",
};

/** Why a post was taken off the schedule, or its suggested time set aside (orchestrator/publishing.ts). */
const calledOff: Dictionary = forEachOf(
  [
    ["the copy was edited after approval", "عُدِّل النص بعد الموافقة"],
    [
      "the visuals went back to the Visual Director after approval",
      "عادت الصور إلى المخرج البصري بعد الموافقة",
    ],
    [
      "a new take replaced one the approval covered",
      "حلّت محاولة جديدة محل محاولة شملتها الموافقة",
    ],
    [
      "the platform frames or video changed after the approval",
      "تغيّرت إطارات المنصات أو الفيديو بعد الموافقة",
    ],
    ["the post's approval no longer stands", "لم تعد الموافقة على المنشور سارية"],
    ["the content changed after it was approved", "تغيّر المحتوى بعد الموافقة عليه"],
    ["the content uses the client's banned words", "يحتوي على كلمات يحظرها العميل"],
    [
      "the client's answer no longer approves this post",
      "ردّ العميل الأخير لا يتضمن الموافقة على هذا المنشور",
    ],
    ["the campaign was archived", "أُرشفت الحملة"],
    ["the client was archived", "أُرشف العميل"],
    ["the post changed after this time was suggested", "تغيّر المنشور بعد اقتراح هذا الوقت"],
    [
      "the post was approved again, and a new time was suggested",
      "تمت الموافقة على المنشور مجددًا واقتُرح وقت جديد",
    ],
    [
      "the post was approved again, and scheduled at once by the client's setting",
      "تمت الموافقة على المنشور مجددًا وجُدول مباشرةً حسب إعداد العميل",
    ],
    ["{name} put it on the calendar on {date}", "وُضع على التقويم في {date} من {name}"],
    [
      "{name} changed it to {day} {date} {month} {time}",
      "تغيّر إلى {day} {date} {month} {time} من {name}",
    ],
  ],
  (why, arabic) => ({
    [why]: arabic,
    [`Cancelled: ${why}`]: `أُلغي: ${arabic}`,
    [`Cancelled at publish time: ${why}`]: `أُلغي عند موعد النشر: ${arabic}`,
    [`Set aside: ${why}`]: `نُحّي جانبًا: ${arabic}`,
  }),
);

/** Why a time was picked: publishing/slot-optimizer.ts, publishing/schedule.ts, the calendar. */
const slotReasons: Dictionary = {
  Sun: "الأحد",
  Mon: "الاثنين",
  Tue: "الثلاثاء",
  Wed: "الأربعاء",
  Thu: "الخميس",
  Fri: "الجمعة",
  Sat: "السبت",
  ...forEachOf(
    [
      ["peak hour", "ساعة ذروة على {platform}"],
      ["hour next to a peak", "ساعة قريبة من الذروة على {platform}"],
      ["ordinary daytime hour", "ساعة نهار عادية على {platform}"],
      ["night hour", "ساعة ليلية على {platform}"],
    ],
    (hour, arabic) =>
      perPlatform({
        [`{platform} ${hour}: {day} {time}`]: `${arabic}: {day} {time}`,
        [`{platform} ${hour}: {day} {time}. 1 past post on {weekday} {between} scored {score} on average`]: `${arabic}: {day} {time}. متوسط منشور سابق واحد يوم {weekday} بين {between}: {score}`,
        [`{platform} ${hour}: {day} {time}. {count} past posts on {weekday} {between} scored {score} on average`]:
          {
            two: `${arabic}: {day} {time}. متوسط منشورين سابقين يوم {weekday} بين {between}: {score}`,
            few: `${arabic}: {day} {time}. متوسط {count} منشورات سابقة يوم {weekday} بين {between}: {score}`,
            other: `${arabic}: {day} {time}. متوسط {count} منشورًا سابقًا يوم {weekday} بين {between}: {score}`,
          },
      }),
  ),
  "On the plan's target date": "في التاريخ المستهدف بالخطة",
  "1 day before the plan's target date": "قبل التاريخ المستهدف بالخطة بيوم",
  "1 day after the plan's target date": "بعد التاريخ المستهدف بالخطة بيوم",
  "{count} days before the plan's target date": {
    two: "قبل التاريخ المستهدف بالخطة بيومين",
    few: "قبل التاريخ المستهدف بالخطة بـ{count} أيام",
    other: "قبل التاريخ المستهدف بالخطة بـ{count} يومًا",
  },
  "{count} days after the plan's target date": {
    two: "بعد التاريخ المستهدف بالخطة بيومين",
    few: "بعد التاريخ المستهدف بالخطة بـ{count} أيام",
    other: "بعد التاريخ المستهدف بالخطة بـ{count} يومًا",
  },
  ...reasons({ "Top-scored slot: {reason}.": "أعلى المواعيد تقييمًا: {reason}." }),
  "Top-scored slot: {reason}. Approved by {name}.":
    "أعلى المواعيد تقييمًا: {reason}. تمت الموافقة من {name}.",
  "Top-scored slot: score {score}.": "أعلى المواعيد تقييمًا: بتقييم {score}.",
  "{day} {date} {month} {time} was taken meanwhile. {reason}":
    "حُجز موعد {day} {date} {month} {time} في هذه الأثناء. {reason}",
  "{reason} Approved by {name}.": "{reason} تمت الموافقة من {name}.",
  "Chosen by {name}.": "اختيار {name}.",
  "Scheduled on {date} by {name}, at the day's best free hour. {reason}":
    "جُدول في {date} من {name}، في أفضل ساعة متاحة ذلك اليوم. {reason}",
  "Moved to {date} by {name}, at the day's best free hour. {reason}":
    "نُقل إلى {date} من {name}، في أفضل ساعة متاحة ذلك اليوم. {reason}",
  "Retried by {name}: publishing now.": "أُعيدت المحاولة من {name}: جارٍ النشر الآن.",
  "Cancelled by {name}": "أُلغي من {name}",
};

/** Why a post couldn't get a time (publishing/schedule.ts): said alone, in a list, or in an alert. */
const scheduleProblems: Dictionary = {
  ...reasons({
    "the campaign window ended on {date}; put it on a day on the calendar":
      "انتهت مدة الحملة في {date}. اختر له يومًا من التقويم",
    "no free slot is left in the campaign window ({start} to {end}); put it on a day on the calendar":
      "لم يبقَ موعد متاح ضمن مدة الحملة (من {start} إلى {end}). اختر له يومًا من التقويم",
    "the post has no copy to publish": "لا يوجد نص للمنشور",
    "it doesn't take reel posts": "لا تقبل المنصة منشورات الريل",
    "it doesn't take tiktok posts": "لا تقبل المنصة فيديوهات تيك توك",
    "it doesn't take story posts": "لا تقبل المنصة الستوري",
    "it doesn't take carousel posts": "لا تقبل المنصة الكاروسيل",
    "it doesn't take static posts": "لا تقبل المنصة الصور الثابتة",
    "the post breaks its publishing rules: {problem}": "المنشور يخالف قواعد النشر: {problem}",
    "it uses the client's banned words {words}": "يحتوي على كلمات يحظرها العميل: {words}",
    "several {platform} accounts are connected and none is chosen to publish through; choose one in the client's accounts, then put it on a day on the calendar":
      "هناك أكثر من حساب مرتبط على {platform} ولم يُختر أيها للنشر. اختر واحدًا من حسابات العميل، ثم اختر للمنشور يومًا من التقويم",
  }),
  ...forEachOf(PLATFORMS, (platform, arabic) => ({
    [`{first}; ${platform}: {second}`]: `{first}؛ ${arabic}: {second}`,
  })),
  ...postReasons({
    "Not scheduled on {platform}: {problem}": "لم يُجدول على {platform}: {problem}",
    "The Publisher couldn't schedule it: {reason}": "تعذّرت جدولته: {reason}",
    "Suggested time ran out: the time suggested for {platform} wasn't approved in time; change it to a later time in the publishing plan":
      "فات الوقت المقترح: لم تتم الموافقة على الوقت المقترح على {platform} قبل موعده. غيّره إلى وقت لاحق في خطة النشر",
    "Suggested time ran out: the time suggested for {platform} and {other} wasn't approved in time; change it to a later time in the publishing plan":
      "فات الوقت المقترح: لم تتم الموافقة على الوقت المقترح على {platform} و{other} قبل موعده. غيّره إلى وقت لاحق في خطة النشر",
  }),
  "p{number}'s suggested time for {platform} wasn't approved in time. Change it to a later time in the publishing plan.":
    "فات الوقت المقترح للمنشور p{number} على {platform} دون موافقة. غيّره إلى وقت لاحق في خطة النشر.",
  "p{number}'s suggested time for {platform} and {other} wasn't approved in time. Change it to a later time in the publishing plan.":
    "فات الوقت المقترح للمنشور p{number} على {platform} و{other} دون موافقة. غيّره إلى وقت لاحق في خطة النشر.",
  ...reasons({
    "The Publisher couldn't schedule {post} on {platform}: {problem}.":
      "لم يتمكن مسؤول النشر من جدولة {post} على {platform}: {problem}.",
  }),
  "The Publisher couldn't schedule {post}: {reason}. Pick its days on the calendar.":
    "لم يتمكن مسؤول النشر من جدولة {post}: {reason}. اختر أيامه من التقويم.",
};

/** What a platform can't take, in the files or the caption. */
const publishRules: Dictionary = listed({
  // payload.ts, renditions.ts, packages/providers/src/publish/validate.ts: the files and the caption
  "Take {shot} can't go out: {reason}.": "لا يمكن نشر محاولة اللقطة {shot}: {reason}.",
  "it has no stored file to cut the platform's frame from":
    "لا يوجد لها ملف محفوظ يُؤخذ منه إطار المنصة",
  "The master {file} is missing from storage, so its JPEG can't be made":
    "الملف الأصلي {file} غير موجود في التخزين، فلا يمكن إنشاء صورة JPEG منه",
  "Frame {position} of the {platform} variant isn't ready to publish ({status}).":
    "الإطار {position} من نسخة {platform} غير جاهز للنشر ({status}).",
  "The {platform} variant's video isn't assembled yet.":
    "لم يكتمل دمج مشاهد فيديو نسخة {platform} بعد.",
  "The {platform} variant's video was assembled from other takes than its frames show.":
    "فيديو نسخة {platform} مدمج من محاولات غير التي تظهر في إطاراتها.",
  "Take {shot} isn't ready to publish ({status}).":
    "محاولة اللقطة {shot} غير جاهزة للنشر ({status}).",
  "The post has no visuals to publish.": "لا توجد للمنشور صور أو فيديو لنشرها.",
  ...forEachOf(
    [
      ["A story", "الستوري"],
      ["A single-image post", "المنشور بصورة واحدة"],
      ["A reel", "الريل"],
      ["A carousel", "الكاروسيل"],
      ["A photo post", "منشور الصور"],
    ],
    (what, arabic) => ({
      [`${what} takes exactly 1 media file, not {count}.`]: `${arabic} يحتاج إلى ملف واحد فقط، والموجود {count}.`,
      [`${what} takes {least} to {most} media files, not {count}.`]: `${arabic} يحتاج إلى ما بين {least} و{most} ملفات، والموجود {count}.`,
      [`${what} takes IMAGE, not VIDEO.`]: `${arabic} يقبل الصور فقط، وليس الفيديو.`,
      [`${what} takes VIDEO, not IMAGE.`]: `${arabic} يقبل الفيديو فقط، وليس الصور.`,
      [`${what}'s video must run {least}–{most}s, not {length}s.`]: `مدة الفيديو في ${arabic} يجب أن تكون بين {least} و{most} ثانية، ومدة هذا الفيديو {length}.`,
    }),
  ),
  "The caption with its hashtags runs {length} characters; the platform takes {most}.": {
    by: "length",
    few: "طول الكابشن مع الهاشتاغات {length} أحرف، والمنصة تقبل {most}.",
    many: "طول الكابشن مع الهاشتاغات {length} حرفًا، والمنصة تقبل {most}.",
    other: "طول الكابشن مع الهاشتاغات {length} حرف، والمنصة تقبل {most}.",
  },
  "{count} hashtags; the platform takes {most}.": "عدد الهاشتاغات {count}، والمنصة تقبل {most}.",
  "The platform fetches images as {types} only, not {type}.":
    "لا تقبل المنصة الصور إلا بصيغة {types}، وليس {type}.",
  "A feed image must be {least}:1 to {most}:1 (width to height); {pixels} is {ratio}:1.":
    "نسبة عرض صورة الموجز إلى ارتفاعها يجب أن تكون بين {least}:1 و{most}:1، ونسبة هذه الصورة ({pixels}) هي {ratio}:1.",
  "The platform fetches media itself, so {url} must be a public https URL.":
    "المنصة تجلب الملفات بنفسها، لذلك يجب أن يكون {url} رابط https عامًا.",
});

/** Why a post didn't go out: publishing/guards.ts, publish-service.ts, payload.ts, renditions.ts. */
const publishFailures: Dictionary = postReasons({
  // guards.ts: the account
  "No {platform} account is connected to publish through":
    "لا يوجد حساب {platform} مرتبط للنشر عبره",
  "None of the client's {platform} accounts is chosen to publish through; choose one in the client's accounts":
    "لم يُختر أي من حسابات العميل على {platform} للنشر. اختر واحدًا من حسابات العميل",
  "The job's account is a {account} account, not {platform}":
    "الحساب المحدد للنشر هو حساب {account} وليس {platform}",
  "The {platform} account is expired; reconnect it": "انتهت صلاحية ربط حساب {platform}. أعد ربطه",
  "The {platform} account is revoked; reconnect it": "أُلغيت صلاحية حساب {platform}. أعد ربطه",
  "The {platform} account is error; reconnect it": "هناك خطأ في ربط حساب {platform}. أعد ربطه",
  "The {platform} account's token can't be decrypted with the current key; reconnect it":
    "تعذّرت قراءة رمز الوصول لحساب {platform} بالمفتاح الحالي. أعد ربط الحساب",
  "The {platform} account's access token lapsed on {time} and couldn't be renewed yet":
    "انتهى رمز الوصول لحساب {platform} في {time} ولم يتجدد بعد",
  "The {platform} account's token expired on {time}; reconnect it":
    "انتهى رمز الوصول لحساب {platform} في {time}. أعد ربط الحساب",
  "The {platform} account's token lacks {permissions}; reconnect it with publishing permissions":
    "ربط حساب {platform} تنقصه الصلاحيات {permissions}. أعد ربطه مع منح صلاحيات النشر",
  // guards.ts: the approval
  "The post's campaign is archived": "حملة المنشور مؤرشفة",
  "The client is archived": "العميل مؤرشف",
  ...forEachOf(
    [
      ["idea", "فكرة"],
      ["drafting", "قيد الكتابة"],
      ["visualizing", "قيد تجهيز الصور"],
      ["adapting", "قيد التجهيز للمنصات"],
      ["qa", "قيد مراجعة المدير"],
      ["pending approval", "بانتظار الموافقة"],
      ["changes requested", "طُلبت تعديلات عليه"],
      ["publishing", "قيد النشر"],
      ["scheduled", "مجدول"],
      ["live", "تم نشره"],
      ["scored", "تم تقييمه"],
      ["failed", "تعذّر نشره"],
    ],
    (status, arabic) => ({
      [`The post is ${status}, not approved`]: `لا توجد موافقة على المنشور (حالته الآن: ${arabic})`,
      [`Only an approved post can be scheduled; this one is ${status}`]: `لا يُجدول إلا منشور تمت الموافقة عليه، وحالة هذا المنشور: ${arabic}`,
    }),
  ),
  ...forEachOf(
    [
      ["pending", "مفتوحة"],
      ["changes requested", "انتهت بطلب تعديلات"],
      ["cancelled", "ملغاة"],
    ],
    (status, arabic) => ({
      [`The post's latest approval round is ${status}, not approved`]: `آخر جولة موافقة على المنشور ${arabic}`,
      [`This post's latest approval round is ${status}, not approved, so it can't be scheduled`]: `آخر جولة موافقة على هذا المنشور ${arabic}، فلا يمكن جدولته`,
    }),
  ),
  "The post has no approval round": "لا توجد جولة موافقة للمنشور",
  "The post's content changed after it was approved": "تغيّر محتوى المنشور بعد الموافقة عليه",
  "The client asked for changes to this post": "طلب العميل تعديلات على هذا المنشور",
  "The client hasn't approved this version of the post":
    "لم يوافق العميل على هذه النسخة من المنشور",
  "The post uses the client's banned words: {words}":
    "يحتوي المنشور على كلمات يحظرها العميل: {words}",

  // publish-service.ts: what the platform answered
  ...perPlatform({
    "{platform} can't take this post: {reason}": "لا يقبل {platform} هذا المنشور: {reason}",
    "{platform} refused the account's token: {reason}":
      "رفض {platform} رمز الوصول للحساب: {reason}",
    "{platform} is rate-limiting the account: {reason}":
      "بلغ الحساب حد النشر المسموح على {platform}: {reason}",
    "{platform} couldn't process the media: {reason}":
      "لم يتمكن {platform} من معالجة الصور أو الفيديو: {reason}",
    "{platform} is unavailable: {reason}": "{platform} غير متاح الآن: {reason}",
    "{platform} rejected the post: {reason}": "رفض {platform} المنشور: {reason}",
    "{platform} isn't set up for publishing: {reason}": "النشر على {platform} غير مُعدّ: {reason}",
    "{platform} may already have the post: {reason}":
      "ربما وصل المنشور إلى {platform} فعلًا: {reason}",
    "{platform} publishing was switched to dry run (PUBLISH_MODE or its credentials) while this live publish was under way; check the {platform} account, then retry it":
      "تحوّل النشر على {platform} إلى الوضع التجريبي (PUBLISH_MODE أو بيانات الربط) أثناء نشر هذا المنشور. تحقّق من حساب {platform}، ثم أعد المحاولة",
    "{platform} was still processing the media after {count} min": {
      few: "ما زال {platform} يعالج الصور أو الفيديو بعد {count} دقائق",
      other: "ما زال {platform} يعالج الصور أو الفيديو بعد {count} دقيقة",
    },
  }),
  "{message} (its token was renewed; trying again)":
    "{message} (تجدد رمز الوصول، وستُعاد المحاولة)",
  "{message} (TikTok couldn't renew its token yet; trying again)":
    "{message} (لم يجدد تيك توك رمز الوصول بعد، وستُعاد المحاولة)",
  "{message} (gave up after {count} attempts)": {
    one: "{message} (توقفت المحاولات بعد محاولة واحدة)",
    two: "{message} (توقفت المحاولات بعد محاولتين)",
    few: "{message} (توقفت المحاولات بعد {count} محاولات)",
    other: "{message} (توقفت المحاولات بعد {count} محاولة)",
  },
  "{message}; trying again shortly": "{message}. ستُعاد المحاولة بعد قليل",
  "publishing stopped on an unexpected error: {reason}": "توقف النشر بسبب خطأ غير متوقع: {reason}",
  "publishing couldn't start ({reason}); retry it": "تعذّر بدء النشر ({reason}). أعد المحاولة",
  "the {platform} account is gone or its token can't be decrypted; reconnect it":
    "لم يعد حساب {platform} موجودًا أو تعذّرت قراءة رمز الوصول الخاص به. أعد ربطه",
  "publishing stalled right after {platform} was sent the post, so it may be live already: check {same}, then retry to post it again, or cancel the job":
    "توقف النشر مباشرةً بعد إرسال المنشور إلى {platform}، فربما نُشر فعلًا. تحقّق من {same}، ثم أعد المحاولة لنشره مجددًا أو ألغِ العملية",
  "publishing stalled with nothing left working on it; retry it to resume":
    "توقف النشر ولم يعد هناك ما يعمل عليه. أعد المحاولة للمتابعة",
  "an unexpected error": "خطأ غير متوقع",
  "it ended early": "انتهى قبل أوانه",
  // outcomes.ts
  "{reason}, and an earlier attempt already reached {platform}, so the post may be there: check {same}, then cancel this job":
    "{reason}، وقد وصلت محاولة سابقة إلى {platform}، فربما كان المنشور هناك. تحقّق من {same}، ثم ألغِ هذه العملية",

  "Not publishable: {problem}": "لا يمكن نشره: {problem}",
  "{problems} (and {count} more)": {
    one: "{problems} (ومشكلة أخرى)",
    two: "{problems} (ومشكلتان أخريان)",
    other: "{problems} (ومشكلات أخرى: {count})",
  },

  // packages/providers/src/publish/tiktok*.ts
  ...forEachOf([[""], [" (TikTok: {code})"]], (code) => {
    const entries: Dictionary = {
      "TikTok no longer accepts the account's access token; reconnect the TikTok account":
        "لم يعد تيك توك يقبل رمز الوصول لهذا الحساب. أعد ربط حساب تيك توك",
      "the account's token doesn't allow posting (video.publish); reconnect the TikTok account and allow it":
        "ربط الحساب لا يسمح بالنشر (video.publish). أعد ربط حساب تيك توك واسمح به",
      "TikTok is rate-limiting the app; the post goes out on a later try":
        "بلغ التطبيق حد الطلبات على تيك توك. سيُنشر المنشور في محاولة لاحقة",
      "the app reached TikTok's daily cap on creators posting through it":
        "بلغ التطبيق الحد اليومي لعدد الحسابات التي تنشر عبره على تيك توك",
      "the creator reached TikTok's daily limit on posts published through apps; retry the post tomorrow":
        "بلغ الحساب الحد اليومي للمنشورات عبر التطبيقات على تيك توك. أعد محاولة النشر غدًا",
      "TikTok has blocked this account from posting; the creator has to resolve it in the TikTok app before anything can go out":
        "منع تيك توك هذا الحساب من النشر. يجب حل ذلك من تطبيق تيك توك قبل نشر أي شيء",
      "TikTok only pulls media from domains verified for the app: verify the asset domain in the TikTok developer portal, then retry":
        "لا يجلب تيك توك الملفات إلا من نطاقات موثَّقة للتطبيق. وثّق نطاق الملفات في بوابة مطوّري تيك توك، ثم أعد المحاولة",
      "the privacy level the post was sent with isn't one the creator's account offers; retry to pick again":
        "مستوى الخصوصية الذي أُرسل به المنشور غير متاح لهذا الحساب. أعد المحاولة لاختيار غيره",
      "until TikTok audits the app it can only post to private accounts: make the TikTok account private, or finish the app audit":
        "لا ينشر التطبيق إلا على الحسابات الخاصة حتى يراجعه تيك توك. اجعل حساب تيك توك خاصًا، أو أكمل مراجعة التطبيق",
      "TikTok had an internal error": "حدث خطأ داخلي لدى تيك توك",
      "TikTok gave up on post {id}: {reason}": "أوقف تيك توك نشر المنشور {id}: {reason}",
    };
    return also(
      entries,
      (text) => `${text}${code}`,
      (text) => `${text}${code && " (تيك توك: {code})"}`,
    );
  }),
  "TikTok gave up on post {id}": "أوقف تيك توك نشر المنشور {id}",
  "the creator removed the app's access while the post was processing; reconnect it":
    "أُلغيت صلاحية التطبيق من الحساب أثناء معالجة المنشور. أعد ربطه",
  "TikTok flagged the caption as spam; edit it and approve the post again":
    "صنّف تيك توك الكابشن محتوى مزعجًا. عدّله ووافق على المنشور من جديد",
  "TikTok flagged the post as spam": "صنّف تيك توك المنشور محتوى مزعجًا",
  "the post was cancelled on TikTok before it went out": "أُلغي المنشور على تيك توك قبل نشره",
  "TikTok couldn't download the video from its URL": "لم يتمكن تيك توك من تنزيل الفيديو من رابطه",
  "TikTok couldn't download the photos from their URLs":
    "لم يتمكن تيك توك من تنزيل الصور من روابطها",
  "TikTok doesn't take the file's format": "لا يقبل تيك توك صيغة هذا الملف",
  "the video's length is outside what the creator may post":
    "مدة الفيديو خارج الحد المسموح لهذا الحساب",
  "TikTok doesn't take the video's frame rate": "لا يقبل تيك توك معدل إطارات هذا الفيديو",
  "TikTok doesn't take the picture's size": "لا يقبل تيك توك مقاس هذه الصورة",
  "TikTok failed to process the media internally": "تعذّرت معالجة الملفات لدى تيك توك",
  "TikTok refused {call} ({code}): {detail}": "رفض تيك توك الطلب {call} ({code}): {detail}",
  "TikTok answered {call} with HTTP {status}": "ردّ تيك توك على {call} برمز HTTP {status}",
  "TikTok did not answer {call} within {time} ms":
    "لم يرد تيك توك على {call} خلال {time} مللي ثانية",
  "TikTok could not be reached for {call}: {reason}": "تعذّر الوصول إلى تيك توك ({call}): {reason}",
  "TikTok answered {call} unexpectedly: {reason}":
    "أرسل تيك توك ردًا غير متوقع على {call}: {reason}",
  "TikTok answered {call} unexpectedly at {path}: {reason}":
    "أرسل تيك توك ردًا غير متوقع على {call} \u200f({path}): {reason}",
  "TikTok answered {call} with a body that isn't JSON":
    "أرسل تيك توك ردًا لا يمكن قراءته على {call}",
  "Publishing to TikTok failed: {reason}": "تعذّر النشر على تيك توك: {reason}",
  'A TikTok photo title takes {most} characters; "{title}" runs {length}.': {
    by: "most",
    few: "أقصى طول لعنوان صور تيك توك {most} أحرف، وطول «{title}» هو {length}.",
    many: "أقصى طول لعنوان صور تيك توك {most} حرفًا، وطول «{title}» هو {length}.",
    other: "أقصى طول لعنوان صور تيك توك {most} حرف، وطول «{title}» هو {length}.",
  },
  "A TikTok photo description takes {most} characters; this one runs {length}.": {
    by: "most",
    few: "أقصى طول لوصف صور تيك توك {most} أحرف، وطول هذا الوصف {length}.",
    many: "أقصى طول لوصف صور تيك توك {most} حرفًا، وطول هذا الوصف {length}.",
    other: "أقصى طول لوصف صور تيك توك {most} حرف، وطول هذا الوصف {length}.",
  },
  "TikTok lets @{account} post videos of up to {most}s; this one runs {length}s.": {
    by: "most",
    few: "يسمح تيك توك للحساب @{account} بفيديوهات حتى {most} ثوانٍ، ومدة هذا الفيديو {length}.",
    other: "يسمح تيك توك للحساب @{account} بفيديوهات حتى {most} ثانية، ومدة هذا الفيديو {length}.",
  },
  "TikTok put post {id} in the creator's inbox instead of publishing it: nothing is live yet, and the creator finishes it in the TikTok app (or a retry posts it again)":
    "وضع تيك توك المنشور {id} في صندوق وارد الحساب بدلًا من نشره. لم يُنشر شيء بعد، ويكتمل النشر من تطبيق تيك توك (أو بإعادة المحاولة)",
  'Cannot resume "{id}": it isn\'t a TikTok publish_id. Cancel the job and approve the post again to start over.':
    "لا يمكن متابعة «{id}» لأنه ليس معرّف نشر من تيك توك. ألغِ العملية ووافق على المنشور من جديد للبدء من الأول.",
  "A TikTok init went out but its publish_id was never recorded (the worker stopped first), so TikTok may be posting it already: check the creator's TikTok profile, then retry to post it again or cancel the job":
    "أُرسل المنشور إلى تيك توك لكن لم يُسجَّل معرّفه، فربما يُنشر الآن. تحقّق من حساب تيك توك، ثم أعد المحاولة لنشره مجددًا أو ألغِ العملية",
  "TikTok accepted the post (publish_id {id}) but it couldn't be recorded: check the creator's TikTok profile before retrying":
    "قبل تيك توك المنشور (publish_id {id}) لكن تعذّر تسجيله. تحقّق من حساب تيك توك قبل إعادة المحاولة",
  "@{account}'s TikTok account doesn't offer {level}; it offers {offered}":
    "حساب تيك توك @{account} لا يتيح {level}، والمتاح {offered}",
  "@{account}'s TikTok account doesn't offer {level} (until TikTok audits the app, posts can only go out SELF_ONLY); it offers {offered}":
    "حساب تيك توك @{account} لا يتيح {level} (لا يُنشر إلا بخصوصية SELF_ONLY حتى يراجع تيك توك التطبيق)، والمتاح {offered}",
  "TikTok answered the {kind} init with an unusable publish_id; check the creator's TikTok profile before retrying":
    "أرسل تيك توك معرّف نشر لا يمكن استخدامه. تحقّق من حساب تيك توك قبل إعادة المحاولة",
  "The {kind} init went out but its answer was lost ({reason}), so TikTok may be posting it already: check the creator's TikTok profile, then retry to post it again or cancel the job":
    "أُرسل المنشور إلى تيك توك لكن ضاع الرد ({reason})، فربما يُنشر الآن. تحقّق من حساب تيك توك، ثم أعد المحاولة لنشره مجددًا أو ألغِ العملية",
  "Publishing to TikTok needs a connected TikTok account":
    "النشر على تيك توك يحتاج إلى حساب تيك توك مرتبط",
  "The TikTok account {account} has no access token": "لا يوجد رمز وصول لحساب تيك توك {account}",
  "Live TikTok publishing needs TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET":
    "النشر الفعلي على تيك توك يحتاج إلى TIKTOK_CLIENT_KEY وTIKTOK_CLIENT_SECRET",

  // packages/providers/src/publish/meta*.ts, graph-client.ts
  "Meta refused {call} ({code}): {reason}": "رفضت ميتا الطلب {call} ({code}): {reason}",
  "Meta refused {call}: {reason}": "رفضت ميتا الطلب {call}: {reason}",
  "Meta answered {call} unexpectedly: {reason}": "أرسلت ميتا ردًا غير متوقع على {call}: {reason}",
  "Meta answered {call} unexpectedly at {path}: {reason}":
    "أرسلت ميتا ردًا غير متوقع على {call} \u200f({path}): {reason}",
  "Meta answered {call} with a body that isn't JSON": "أرسلت ميتا ردًا لا يمكن قراءته على {call}",
  "Meta answered {call} with HTTP {status}": "ردّت ميتا على {call} برمز HTTP {status}",
  "Meta did not answer {call} within {time} ms": "لم ترد ميتا على {call} خلال {time} مللي ثانية",
  "Meta could not be reached for {call}: {reason}": "تعذّر الوصول إلى ميتا ({call}): {reason}",
  "no message": "دون رسالة",
  "Publishing to Meta failed: {reason}": "تعذّر النشر عبر ميتا: {reason}",
  ...forEachOf(
    [
      ["photo post", "المنشور المصوّر"],
      ["multi-photo post", "المنشور متعدد الصور"],
      ["photo story", "ستوري الصورة"],
      ["video story", "ستوري الفيديو"],
      ["reel", "الريل"],
      ["video", "الفيديو"],
    ],
    (what, arabic) => ({
      [`Facebook did not accept the ${what}`]: `لم يقبل فيسبوك ${arabic}`,
      [`an earlier attempt sent the ${what} to Facebook and never recorded the answer, so it may be on the Page already: check the Page, then retry to post it again, or cancel the job`]: `أرسلت محاولة سابقة ${arabic} إلى فيسبوك دون تسجيل الرد، فربما كان منشورًا على الصفحة. تحقّق من الصفحة، ثم أعد المحاولة لنشره مجددًا أو ألغِ العملية`,
      [`{reason}. Facebook may have published the ${what} anyway, so it isn't retried automatically: check the Page, then retry or cancel the job`]: `{reason}. ربما نشر فيسبوك ${arabic} رغم ذلك، لذلك لن تُعاد المحاولة تلقائيًا. تحقّق من الصفحة، ثم أعد المحاولة أو ألغِ العملية`,
    }),
  ),
  "Facebook could not process video {id} ({status})":
    "تعذّرت معالجة الفيديو {id} لدى فيسبوك ({status})",
  "Facebook could not process video {id} ({status}): {reason}":
    "تعذّرت معالجة الفيديو {id} لدى فيسبوك ({status}): {reason}",
  "Facebook could not fetch {url}": "لم يتمكن فيسبوك من جلب الملف {url}",
  "Instagram's publishing limit is reached: {used} of {limit} posts in the last {hours} hours. The post goes out once the window frees up.":
    "بلغ الحساب حد النشر على إنستغرام: {used} من {limit} منشورًا في آخر {hours} ساعة. سيُنشر المنشور عندما يتاح مكان.",
  "Instagram could not process the media; container {id} is {status}":
    "لم يتمكن إنستغرام من معالجة الصور أو الفيديو (الحاوية {id}، الحالة {status})",
  "Instagram could not process the media; container {id} is {status}: {reason}":
    "لم يتمكن إنستغرام من معالجة الصور أو الفيديو (الحاوية {id}، الحالة {status}): {reason}",
  "Instagram could not process the media; container {id} is {status} (containers expire 24 hours after they are created)":
    "لم يتمكن إنستغرام من معالجة الصور أو الفيديو (الحاوية {id}، الحالة {status}). تنتهي صلاحية الحاوية بعد 24 ساعة من إنشائها",
  "Instagram already published container {id}, but this job never recorded the post; check the account before publishing again":
    "نشر إنستغرام هذا المنشور (الحاوية {id}) لكن لم يُسجَّل لدينا. تحقّق من الحساب قبل النشر مجددًا",
  "Instagram reported no publishing limit for the account": "لم يحدد إنستغرام حد النشر لهذا الحساب",
  'Cannot resume container "{id}": {reason}. Cancel the job and approve the post again to start over.':
    "لا يمكن متابعة الحاوية «{id}»: {reason}. ألغِ العملية ووافق على المنشور من جديد للبدء من الأول.",
  "it isn't a Meta publish in progress": "ليست عملية نشر جارية على ميتا",
  "it was started as {kind}, not {other}": "بدأت بنوع {kind} وليس {other}",
  "it holds more media than the post has": "فيها ملفات أكثر مما في المنشور",
  "Live Meta publishing needs META_APP_ID and META_APP_SECRET":
    "النشر الفعلي عبر ميتا يحتاج إلى META_APP_ID وMETA_APP_SECRET",
  "Publishing to {platform} needs a connected {same} account":
    "النشر على {platform} يحتاج إلى حساب {same} مرتبط",
  "The {platform} account {account} has no access token":
    "لا يوجد رمز وصول لحساب {platform} \u200f({account})",
});

/** Social accounts and their tokens: services/oauth*.ts, services/social-accounts.ts, publishing/tokens.ts. */
const socialAccounts: Dictionary = {
  ...forEachOf(
    [
      ["Meta", "ميتا", "META_APP_ID and META_APP_SECRET", "META_APP_ID وMETA_APP_SECRET"],
      [
        "TikTok",
        "تيك توك",
        "TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET",
        "TIKTOK_CLIENT_KEY وTIKTOK_CLIENT_SECRET",
      ],
    ],
    (service, arabic, settings, arabicSettings) => ({
      [`The ${service} sign-in didn't come back with our state; start the connection again.`]: `لم يعد تسجيل الدخول إلى ${arabic} بالبيانات المتوقعة. ابدأ الربط من جديد.`,
      [`This ${service} sign-in expired or was already used; start the connection again from the client's accounts tab.`]: `انتهت صلاحية تسجيل الدخول إلى ${arabic} أو استُخدم من قبل. ابدأ الربط من جديد من تبويب حسابات العميل.`,
      [`The ${service} sign-in was cancelled, so nothing was connected.`]: `أُلغي تسجيل الدخول إلى ${arabic}، فلم يُربط شيء.`,
      [`${service} didn't send a sign-in code back; start the connection again.`]: `لم يصل رمز تسجيل الدخول من ${arabic}. ابدأ الربط من جديد.`,
      [`${service} refused the sign-in (it may have expired or been used already); start again.`]: `رُفض تسجيل الدخول إلى ${arabic}، فربما انتهت صلاحيته أو استُخدم من قبل. ابدأ من جديد.`,
      [`${service} didn't answer as expected; try connecting again in a minute.`]: `ردّ ${arabic} لم يكن كما هو متوقع. أعد محاولة الربط بعد دقيقة.`,
      [`Connecting ${service} accounts isn't set up on this server yet (${settings}).`]: `ربط حسابات ${arabic} غير مُعدّ على هذا الخادم بعد (${arabicSettings}).`,
      [`The ${service} sign-in failed: no reason given.`]: `تعذّر تسجيل الدخول إلى ${arabic} دون ذكر السبب.`,
      [`The ${service} sign-in failed: {reason}.`]: `تعذّر تسجيل الدخول إلى ${arabic}: {reason}.`,
      [`${service} couldn't be reached to check the token; try again shortly`]: `تعذّر الوصول إلى ${arabic} للتحقق من رمز الوصول. أعد المحاولة بعد قليل`,
    }),
  ),
  "Finish connecting in the same signed-in browser session that started it: sign in and start the connection again.":
    "يجب إكمال الربط من المتصفح والجلسة نفسها التي بدأ منها. سجّل الدخول وابدأ الربط من جديد.",
  "You no longer have permission to connect social accounts.": "لم تعد لديك صلاحية ربط الحسابات.",
  "Meta returned no Facebook Page you manage. Start again and tick the client's Pages on Meta's screen.":
    "لم ترسل ميتا أي صفحة فيسبوك تديرها. ابدأ من جديد وحدّد صفحات العميل في شاشة ميتا.",
  "This list of Meta accounts expired or was already used; connect Meta again from the client's accounts tab.":
    "انتهت صلاحية قائمة حسابات ميتا هذه أو استُخدمت من قبل. اربط ميتا من جديد من تبويب حسابات العميل.",
  "Pick accounts from the list Meta returned.": "اختر الحسابات من القائمة التي أرسلتها ميتا.",
  "One of these accounts was connected to another client meanwhile; reload the list and try again.":
    "رُبط أحد هذه الحسابات بعميل آخر في هذه الأثناء. أعد تحميل القائمة وحاول من جديد.",
  "Something went wrong while connecting the Meta accounts; try again.":
    "حدث خطأ أثناء ربط حسابات ميتا. أعد المحاولة.",
  "TikTok didn't say which account signed in; start the connection again.":
    "لم يحدد تيك توك الحساب الذي سُجّل الدخول به. ابدأ الربط من جديد.",
  "This TikTok account was connected to another client meanwhile; reload and try again.":
    "رُبط حساب تيك توك هذا بعميل آخر في هذه الأثناء. أعد تحميل الصفحة وحاول من جديد.",
  "Something went wrong while connecting the TikTok account; try again.":
    "حدث خطأ أثناء ربط حساب تيك توك. أعد المحاولة.",
  'Facebook Page "{name}" is already connected to {client}. Disconnect it there first, or leave it out; nothing was connected.':
    "صفحة فيسبوك «{name}» مرتبطة بالعميل {client} من قبل. افصلها هناك أولًا أو استبعدها. لم يُربط شيء.",
  'Instagram account "{name}" is already connected to {client}. Disconnect it there first, or leave it out; nothing was connected.':
    "حساب إنستغرام «{name}» مرتبط بالعميل {client} من قبل. افصله هناك أولًا أو استبعده. لم يُربط شيء.",
  "The TikTok account {name} is already connected to {client}. Disconnect it there first; nothing was connected.":
    "حساب تيك توك {name} مرتبط بالعميل {client} من قبل. افصله هناك أولًا. لم يُربط شيء.",
  ...forEachOf(
    [
      ["expired", "انتهت صلاحية ربط هذا الحساب"],
      ["revoked", "أُلغيت صلاحية هذا الحساب"],
      ["error", "هناك خطأ في ربط هذا الحساب"],
    ],
    (status, arabic) => ({
      [`Only an active account can publish; this one is ${status}. Check or reconnect it first`]: `لا يمكن النشر إلا عبر حساب نشط، و${arabic}. تحقّق منه أو أعد ربطه أولًا`,
    }),
  ),
  "This instagram account is already connected": "حساب إنستغرام هذا مرتبط من قبل",
  "This facebook account is already connected": "صفحة فيسبوك هذه مرتبطة من قبل",
  "This tiktok account is already connected": "حساب تيك توك هذا مرتبط من قبل",

  // The alerts about an account: "Instagram account @qahwa: …" (dashboard/alerts.ts, tokens.ts, tiktok-tokens.ts)
  ...forEachOf(
    [
      ["Instagram", "حساب إنستغرام"],
      ["Facebook", "حساب فيسبوك"],
      ["TikTok", "حساب تيك توك"],
    ],
    (platform, account) => ({
      [`${platform} account {name}: {problem}.`]: `${account} {name}: {problem}.`,
      ...forEachOf(
        [
          ["expired", "انتهت صلاحية ربطه"],
          ["revoked", "أُلغيت صلاحيته"],
          ["error", "هناك خطأ في ربطه"],
        ],
        (status, arabic) => ({
          [`${platform} account {name} is ${status}: reconnect it; nothing can publish through it until then.`]: `${account} {name}: ${arabic}. أعد ربطه، فلا يمكن النشر عبره حتى ذلك الحين.`,
          [`${platform} account {name} is ${status}: {reason}. Reconnect it; nothing can publish through it until then.`]: `${account} {name}: ${arabic} ({reason}). أعد ربطه، فلا يمكن النشر عبره حتى ذلك الحين.`,
          [`${platform} account {name} is ${status}: reconnect it, then retry the post.`]: `${account} {name}: ${arabic}. أعد ربطه، ثم أعد محاولة نشر المنشور.`,
        }),
      ),
    }),
  ),
  "its sign-in has run out; reconnect it": "انتهى تسجيل دخوله. أعد ربطه",
  "its token has run out; reconnect it": "انتهى رمز الوصول. أعد ربطه",
  "its sign-in runs out in 1 day; reconnect it before then":
    "ينتهي تسجيل دخوله خلال يوم. أعد ربطه قبل ذلك",
  "its sign-in runs out in {count} days; reconnect it before then": {
    two: "ينتهي تسجيل دخوله خلال يومين. أعد ربطه قبل ذلك",
    few: "ينتهي تسجيل دخوله خلال {count} أيام. أعد ربطه قبل ذلك",
    other: "ينتهي تسجيل دخوله خلال {count} يومًا. أعد ربطه قبل ذلك",
  },
  "its token expires in 1 day; reconnect it before then":
    "ينتهي رمز الوصول خلال يوم. أعد ربطه قبل ذلك",
  "its token expires in {count} days; reconnect it before then": {
    two: "ينتهي رمز الوصول خلال يومين. أعد ربطه قبل ذلك",
    few: "ينتهي رمز الوصول خلال {count} أيام. أعد ربطه قبل ذلك",
    other: "ينتهي رمز الوصول خلال {count} يومًا. أعد ربطه قبل ذلك",
  },
  "its sign-in runs out in 1 day (TikTok refresh tokens last {length} days); reconnect it before then":
    "ينتهي تسجيل دخوله خلال يوم (مدته على تيك توك {length} يومًا). أعد ربطه قبل ذلك",
  "its sign-in runs out in {count} days (TikTok refresh tokens last {length} days); reconnect it before then":
    {
      two: "ينتهي تسجيل دخوله خلال يومين (مدته على تيك توك {length} يومًا). أعد ربطه قبل ذلك",
      few: "ينتهي تسجيل دخوله خلال {count} أيام (مدته على تيك توك {length} يومًا). أعد ربطه قبل ذلك",
      other:
        "ينتهي تسجيل دخوله خلال {count} يومًا (مدته على تيك توك {length} يومًا). أعد ربطه قبل ذلك",
    },
  "its token lacks {permissions}; reconnect it": "ربطه تنقصه الصلاحيات {permissions}. أعد ربطه",
  "its token lacks {permissions}, so its posts' metrics can't be read or scored; reconnect it and grant it":
    "ربطه تنقصه الصلاحية {permissions}، فلا يمكن قراءة أرقام منشوراته أو تقييمها. أعد ربطه وامنحها",
  "its token lacks {permissions}, so its posts' metrics can't be read or scored; reconnect it and grant them":
    "ربطه تنقصه الصلاحيات {permissions}، فلا يمكن قراءة أرقام منشوراته أو تقييمها. أعد ربطه وامنحها",
  "its token can't be decrypted with the current key": "تعذّرت قراءة رمز الوصول بالمفتاح الحالي",
  "its tokens can't be decrypted with the current key": "تعذّرت قراءة رموز الوصول بالمفتاح الحالي",
  "its token expired": "انتهى رمز الوصول",
  "its token no longer works": "لم يعد رمز الوصول يعمل",
  "Meta no longer accepts its token": "لم تعد ميتا تقبل رمز الوصول",
  "its access token expired and it has no refresh token": "انتهى رمز الوصول ولا يوجد ما يجدده",
  "its refresh token expired on {date}": "انتهى تسجيل دخوله في {date}",
  "TikTok refused to refresh its token (the creator may have removed the app)":
    "رفض تيك توك تجديد رمز الوصول (ربما أُزيل التطبيق من الحساب)",
  "its token was refused while reading post metrics": "رُفض رمز الوصول أثناء قراءة أرقام المنشورات",
  "its token was renewed; trying again": "تجدد رمز الوصول، وستُعاد المحاولة",
  "TikTok couldn't renew its token yet; trying again":
    "لم يجدد تيك توك رمز الوصول بعد، وستُعاد المحاولة",
};

/** What is sent to a client and what comes back: reviews, share links, agreements, reports, media plans. */
const clientFacing: Dictionary = {
  // services/client-reviews.ts
  "This post changed while you were looking at it. Reload the page to see it.":
    "تغيّر هذا المنشور أثناء اطّلاعك عليه. أعد تحميل الصفحة لرؤيته.",
  "{post} is cleared to be scheduled, but the Publisher couldn't be queued for it. It will be tried again within a few minutes; if it stays unscheduled, pick its days on the calendar.":
    "أصبح {post} جاهزًا للجدولة، لكن تعذّر تشغيل مسؤول النشر له. ستُعاد المحاولة خلال دقائق، وإن بقي دون موعد فاختر أيامه من التقويم.",
  "This post has no approval round open to send the changes to. Edit it yourself, or set the request aside.":
    "لا توجد جولة موافقة مفتوحة لهذا المنشور تُرسل إليها التعديلات. عدّله بنفسك، أو نحِّ الطلب جانبًا.",
  "You're not an approver for the first step of this client's chain, so you can't send the client's words on; set the request aside, or ask an approver to send it":
    "لست من الموافقين في الخطوة الأولى لهذا العميل، فلا يمكنك إرسال كلامه إلى الوكلاء. نحِّ الطلب جانبًا، أو اطلب من أحد الموافقين إرساله",
  "Only a request for changes needs handling": "لا يحتاج إلى إجراء إلا طلب التعديلات",
  "This request was already handled": "تم التعامل مع هذا الطلب من قبل",
  "The post has changed since the client wrote this, so their comment was about an earlier version and was not sent on. Set it aside, or ask the client again.":
    "تغيّر المنشور منذ أن كتب العميل هذا، فتعليقه يخص نسخة سابقة ولم يُرسل. نحِّه جانبًا، أو اسأل العميل من جديد.",

  // services/share-links.ts
  "This campaign has no client yet, so there is nobody to send it to":
    "لم يُحدَّد عميل لهذه الحملة بعد، فلا يوجد من تُرسل إليه",
  "This link is no longer valid. Ask the team for a new one.":
    "لم يعد هذا الرابط صالحًا. اطلب من الفريق رابطًا جديدًا.",

  // services/contracts.ts, services/contract-template.ts
  "Service agreement": "اتفاقية خدمات",
  "Service agreement: {campaign}": "اتفاقية خدمات: {campaign}",
  "This agreement is still a draft.": "ما زالت هذه الاتفاقية مسودة.",
  "This agreement was sent and its text can't be edited. Withdraw it to make changes.":
    "أُرسلت هذه الاتفاقية ولا يمكن تعديل نصها. اسحبها لإجراء تعديلات.",
  "The client declined this agreement. Withdraw it to make changes.":
    "رفض العميل هذه الاتفاقية. اسحبها لإجراء تعديلات.",
  "This agreement was accepted and can't be changed.": "قُبلت هذه الاتفاقية ولا يمكن تعديلها.",
  "This agreement is void and can't be changed.": "هذه الاتفاقية ملغاة ولا يمكن تعديلها.",
  "Approve this campaign's plan first, then draft the contract from it.":
    "وافق على خطة هذه الحملة أولًا، ثم أنشئ مسودة العقد منها.",
  "Could not reserve a contract number. Try again.": "تعذّر حجز رقم للعقد. أعد المحاولة.",
  "Write the parts still marked {parts} before sending.":
    "اكتب الأجزاء التي ما زالت تحمل العلامة {parts} قبل الإرسال.",
  "This agreement changed while it was being sent.": "تغيّرت هذه الاتفاقية أثناء إرسالها.",
  "This agreement hasn't been sent.": "لم تُرسل هذه الاتفاقية بعد.",
  "This agreement changed after you opened it. Reload the page and read the current text.":
    "تغيّرت هذه الاتفاقية بعد أن فتحتها. أعد تحميل الصفحة واقرأ النص الحالي.",
  "This agreement was already accepted.": "قُبلت هذه الاتفاقية من قبل.",
  "You declined this agreement. Ask the team to send it again.":
    "رفضت هذه الاتفاقية. اطلب من الفريق إرسالها من جديد.",
  "This agreement was already accepted and can't be declined.":
    "قُبلت هذه الاتفاقية من قبل ولا يمكن رفضها.",
  "You already declined this agreement.": "رفضت هذه الاتفاقية من قبل.",

  // services/reports.ts, services/report-build.ts, services/results-model.ts
  "A report covers days that have already happened. Pick an earlier end date.":
    "يغطي التقرير أيامًا مضت فقط. اختر تاريخ نهاية أقرب.",
  "This period's report was already sent, so it is not rebuilt.":
    "أُرسل تقرير هذه الفترة من قبل، لذلك لا يُعاد إنشاؤه.",
  "This report was sent and can't be changed.": "أُرسل هذا التقرير ولا يمكن تعديله.",
  "The numbers aren't built yet. Wait for the build, or build it again.":
    "لم تكتمل الأرقام بعد. انتظر حتى تكتمل، أو أعد إنشاء التقرير.",
  "Write the summary before marking the report ready.": "اكتب الملخص قبل اعتماد التقرير جاهزًا.",
  "Mark the report ready before marking it sent.": "اعتمد التقرير جاهزًا قبل تسجيله مُرسلًا.",
  "This report was sent or is being built again, so it can't be changed now.":
    "أُرسل هذا التقرير أو يُعاد إنشاؤه الآن، فلا يمكن تعديله حاليًا.",
  "Today's agent budget is spent, so the summary wasn't written. Build the report again after midnight UTC, or write the summary yourself.":
    "استُهلكت حصة الوكلاء لهذا اليوم، فلم يُكتب الملخص. أعد إنشاء التقرير بعد منتصف الليل بتوقيت UTC، أو اكتب الملخص بنفسك.",
  "The Analyst couldn't write a summary that passed its checks. Build the report again, or write the summary yourself.":
    "لم يتمكن المحلل من كتابة ملخص يجتاز المراجعة. أعد إنشاء التقرير، أو اكتب الملخص بنفسك.",
  "The report couldn't be built. Try again in a moment.":
    "تعذّر إنشاء التقرير. أعد المحاولة بعد لحظات.",
  "The numbers were refreshed, but the summary was edited while the report was being built, so your text was kept. Build the report again to replace it with a new draft.":
    "حُدّثت الأرقام، لكن الملخص عُدِّل أثناء إنشاء التقرير فأبقينا نصك. أعد إنشاء التقرير لاستبداله بمسودة جديدة.",
  ...forEachOf(
    [
      ["January", "يناير"],
      ["February", "فبراير"],
      ["March", "مارس"],
      ["April", "أبريل"],
      ["May", "مايو"],
      ["June", "يونيو"],
      ["July", "يوليو"],
      ["August", "أغسطس"],
      ["September", "سبتمبر"],
      ["October", "أكتوبر"],
      ["November", "نوفمبر"],
      ["December", "ديسمبر"],
    ],
    (month, arabic) => ({ [month]: arabic, [`${month} {year} report`]: `تقرير ${arabic} {year}` }),
  ),
  "Report for {day} {month} to {endDay} {endMonth} {year}":
    "تقرير الفترة من {day} {month} إلى {endDay} {endMonth} {year}",
  "Report for {day} {month} {year} to {endDay} {endMonth} {endYear}":
    "تقرير الفترة من {day} {month} {year} إلى {endDay} {endMonth} {endYear}",
  ...forEachOf(
    [
      ["in {month} {year}", "في {month} {year}"],
      [
        "between {day} {month} and {endDay} {endMonth} {year}",
        "بين {day} {month} و{endDay} {endMonth} {year}",
      ],
      [
        "between {day} {month} {year} and {endDay} {endMonth} {endYear}",
        "بين {day} {month} {year} و{endDay} {endMonth} {endYear}",
      ],
    ],
    (period, arabic) => ({
      [`{client} had no posts published ${period}.`]: `لم يُنشر أي منشور لحساب {client} ${arabic}.`,
      [`1 post was published for {client} ${period}. Their results haven't been captured yet, so there are no figures to report.`]: `نُشر منشور واحد لحساب {client} ${arabic}. لم تُسجَّل نتائجه بعد، فلا توجد أرقام لعرضها.`,
      [`{count} posts were published for {client} ${period}. Their results haven't been captured yet, so there are no figures to report.`]:
        {
          two: `نُشر منشوران لحساب {client} ${arabic}. لم تُسجَّل نتائجهما بعد، فلا توجد أرقام لعرضها.`,
          few: `نُشرت {count} منشورات لحساب {client} ${arabic}. لم تُسجَّل نتائجها بعد، فلا توجد أرقام لعرضها.`,
          other: `نُشر {count} منشورًا لحساب {client} ${arabic}. لم تُسجَّل نتائجها بعد، فلا توجد أرقام لعرضها.`,
        },
    }),
  ),

  // services/media-plans.ts, services/media-plan-draft.ts
  "A media plan can be asked for once the campaign's plan is approved and its posts are in production.":
    "يمكن طلب الخطة الإعلانية بعد الموافقة على خطة الحملة ودخول منشوراتها مرحلة الإنتاج.",
  "A plan is already being drafted for this campaign. Wait for it.":
    "هناك خطة قيد الكتابة لهذه الحملة. انتظر حتى تكتمل.",
  "Someone just asked for a plan for this campaign. Reload and look again.":
    "طلب أحد أعضاء الفريق خطة لهذه الحملة للتو. أعد تحميل الصفحة.",
  "Only a plan that is waiting for approval can be sent back.":
    "لا يمكن إعادة إلا خطة تنتظر الموافقة.",
  "This plan has had too much feedback to carry on from. Ask for a new plan with a fresh request.":
    "تراكمت على هذه الخطة ملاحظات كثيرة. اطلب خطة جديدة بطلب جديد.",
  "This plan was just approved or replaced.":
    "تمت الموافقة على هذه الخطة للتو أو حلّت محلها نسخة أحدث.",
  "Today's agent budget is spent, so the plan wasn't drafted. Ask again after midnight UTC.":
    "استُهلكت حصة الوكلاء لهذا اليوم، فلم تُكتب الخطة. اطلبها من جديد بعد منتصف الليل بتوقيت UTC.",
  "The campaign has no brief to plan from, so no plan was drafted.":
    "لا يوجد بريف للحملة تُبنى عليه الخطة، فلم تُكتب.",
  "The Media Buyer couldn't draft a plan that passed its checks (the budget adding up, dates, platforms). Ask again, or change the request.":
    "لم يتمكن خبير الإعلانات من كتابة خطة تجتاز المراجعة (مجموع الميزانية والتواريخ والمنصات). اطلبها من جديد، أو غيّر الطلب.",
  "The plan couldn't be drafted. Try again in a moment.":
    "تعذّرت كتابة الخطة. أعد المحاولة بعد لحظات.",
};

/** The team's own work: services/projects.ts, services/team-tasks.ts, services/team-skills.ts, the health marks. */
const teamWork: Dictionary = {
  '"{stage}" is not a stage of this kind of project':
    "«{stage}» ليست مرحلة في هذا النوع من المشاريع",
  "Only the person who added this project, or a manager, can delete it":
    "حذف هذا المشروع متاح لمن أضافه أو لأحد المديرين فقط",
  "Only the person who added this task, or a manager, can delete it":
    "حذف هذه المهمة متاح لمن أضافها أو لأحد المديرين فقط",
  "This has changed since you looked; read it again before setting it aside":
    "تغيّر هذا البند منذ أن رأيته. اقرأه من جديد قبل تنحيته",
  "That item is not yours to bring back": "لا تملك صلاحية إعادة هذا البند",

  // services/team-material.ts
  "The file is empty": "الملف فارغ",
  "The file is larger than {size} MB": "حجم الملف أكبر من {size} ميغابايت",
  "The PDF could not be read: {reason}": "تعذّرت قراءة ملف PDF: {reason}",
  "The DOCX could not be read: {reason}": "تعذّرت قراءة ملف DOCX: {reason}",
  "There is no text to read in this material": "لا يوجد نص يمكن قراءته في هذه المادة",

  // services/team-skills.ts: what the team teaches its agents
  "Proposal {position} has no note to apply": "لا توجد ملاحظة لتطبيقها في المقترح {position}",
  "This upload was already applied": "طُبِّقت هذه المادة من قبل",
  "This upload was undone; upload the material again to teach from it":
    "تم التراجع عن هذه المادة. ارفعها من جديد لتعليم الوكلاء منها",
  "Set aside by the team.": "نحّاها الفريق جانبًا.",
  "Set aside by the team": "نحّاها الفريق جانبًا",
  "Set aside: it touches the standing modest-visuals rule, which uploads never change.":
    "نُحّيت جانبًا: تمسّ قاعدة الاحتشام في الصور، وهي قاعدة ثابتة لا تغيّرها المواد المرفوعة.",
  "Set aside: it touches the standing modest-visuals rule, which uploads never change":
    "نُحّيت جانبًا: تمسّ قاعدة الاحتشام في الصور، وهي قاعدة ثابتة لا تغيّرها المواد المرفوعة",
  '"{note}" is not a note the agents carry': "«{note}» ليست من ملاحظات الوكلاء",
  '{agent} does not carry "{note}"': "لا توجد الملاحظة «{note}» لدى {agent}",
  "The team's notes changed while this was applied. Try again.":
    "تغيّرت ملاحظات الوكلاء أثناء التطبيق. أعد المحاولة.",
  "From the Team tab: {title}": "من صفحة الفريق: {title}",
  "Undo of the Team tab upload: {title}": "تراجع عن مادة مرفوعة من صفحة الفريق: {title}",
  "This upload was already undone": "تم التراجع عن هذه المادة من قبل",
  "Nothing was applied yet": "لم يُطبَّق شيء بعد",
  ...inRow({ "This material is about one client.": "تخص هذه المادة عميلًا واحدًا." }),
  "Confirm to add it to that client's skill file; no agent's notes change.":
    "أكّد لإضافتها إلى ملف المعرفة الخاص به، ولن تتغير ملاحظات أي وكيل.",
  "Nothing to teach: the Manager proposes no change.": "لا جديد للتعليم: لا يقترح المدير أي تغيير.",
  ...inRow({
    "Proposed: one change for {agents}.": "مقترح: تغيير واحد لدى {agents}.",
    "Proposed: {count} changes for {agents}.": {
      two: "مقترح: تغييران لدى {agents}.",
      few: "مقترح: {count} تغييرات لدى {agents}.",
      other: "مقترح: {count} تغييرًا لدى {agents}.",
    },
  }),
  "Nothing has changed yet.": "لم يتغير شيء بعد.",
  ...inRow({
    "About {client}, but its skill file is full; nothing was written.":
      "تخص {client}، لكن ملف المعرفة الخاص به ممتلئ، فلم يُكتب شيء.",
    "About {client}: added to its skill file as version {version}.":
      "تخص {client}: أُضيفت إلى ملف المعرفة الخاص به (النسخة {version}).",
    "No agent's notes changed.": "لم تتغير ملاحظات أي وكيل.",
    "About a client that is archived or gone; nothing was written.":
      "تخص عميلًا مؤرشفًا أو غير موجود، فلم يُكتب شيء.",
    '{agents}: added "{note}" (1 line).': "{agents}: أُضيفت «{note}» (سطر واحد).",
    '{agents}: added "{note}" ({count} lines).': {
      two: "{agents}: أُضيفت «{note}» (سطران).",
      few: "{agents}: أُضيفت «{note}» ({count} أسطر).",
      other: "{agents}: أُضيفت «{note}» ({count} سطرًا).",
    },
    '{agents}: updated "{note}".': "{agents}: حُدّثت «{note}».",
    '{agents}: updated "{note}" (+{count} line, -{number} line).':
      "{agents}: حُدّثت «{note}» (الأسطر المضافة: {count}، المحذوفة: {number}).",
    '{agents}: updated "{note}" (+{count} line, -{number} lines).':
      "{agents}: حُدّثت «{note}» (الأسطر المضافة: {count}، المحذوفة: {number}).",
    '{agents}: updated "{note}" (+{count} lines, -{number} line).':
      "{agents}: حُدّثت «{note}» (الأسطر المضافة: {count}، المحذوفة: {number}).",
    '{agents}: updated "{note}" (+{count} lines, -{number} lines).':
      "{agents}: حُدّثت «{note}» (الأسطر المضافة: {count}، المحذوفة: {number}).",
    '{agents}: updated "{note}" (+{count} line).':
      "{agents}: حُدّثت «{note}» (الأسطر المضافة: {count}).",
    '{agents}: updated "{note}" (-{count} line).':
      "{agents}: حُدّثت «{note}» (الأسطر المحذوفة: {count}).",
    '{agents}: updated "{note}" (+{count} lines).':
      "{agents}: حُدّثت «{note}» (الأسطر المضافة: {count}).",
    '{agents}: updated "{note}" (-{count} lines).':
      "{agents}: حُدّثت «{note}» (الأسطر المحذوفة: {count}).",
    "One note set aside.": "نُحّيت ملاحظة واحدة جانبًا.",
    "One note set aside: {reason}.": "نُحّيت ملاحظة واحدة جانبًا: {reason}.",
    "{count} notes set aside.": {
      two: "نُحّيت ملاحظتان جانبًا.",
      few: "نُحّيت {count} ملاحظات جانبًا.",
      other: "نُحّيت {count} ملاحظة جانبًا.",
    },
    "{count} notes set aside: {reason}.": {
      two: "نُحّيت ملاحظتان جانبًا: {reason}.",
      few: "نُحّيت {count} ملاحظات جانبًا: {reason}.",
      other: "نُحّيت {count} ملاحظة جانبًا: {reason}.",
    },
  }),
  "Nothing changed.": "لم يتغير شيء.",
  ...inRow({
    "Undone: no note back to what they were.": "تم التراجع، ولم تكن هناك ملاحظات لإعادتها.",
    "Undone: one note back to what it was.": "تم التراجع: عادت ملاحظة واحدة إلى ما كانت عليه.",
    "Undone: {count} notes back to what they were.": {
      two: "تم التراجع: عادت ملاحظتان إلى ما كانتا عليه.",
      few: "تم التراجع: عادت {count} ملاحظات إلى ما كانت عليه.",
      other: "تم التراجع: عادت {count} ملاحظة إلى ما كانت عليه.",
    },
  }),
  "{client}'s skill file is back to the version before.":
    "عاد ملف المعرفة الخاص بالعميل {client} إلى نسخته السابقة.",
  "The client's skill file is back to the version before.":
    "عاد ملف المعرفة الخاص بالعميل إلى نسخته السابقة.",
  "{client}'s skill file was saved since, so it was left as it is.":
    "حُفظ ملف المعرفة الخاص بالعميل {client} بعد ذلك، فبقي كما هو.",
  "The client's skill file was saved since, so it was left as it is.":
    "حُفظ ملف المعرفة الخاص بالعميل بعد ذلك، فبقي كما هو.",
};

/** An agent's step, as alerts name it: "Adapter (adapt, p1)" (orchestrator/tasks.ts). */
const steps: Dictionary = {
  ...forEachOf(
    [
      ["Manager", "intake", "المدير", "قراءة البريف"],
      ["Manager", "plan", "المدير", "التخطيط"],
      ["Manager", "steer", "المدير", "الرد في المحادثة"],
      ["Manager", "qa", "المدير", "المراجعة"],
      ["Strategist", "strategy", "خبير الاستراتيجية", "الاستراتيجية"],
      ["Copywriter", "write", "كاتب المحتوى", "الكتابة"],
      ["Visual Director", "direct", "المخرج البصري", "اللقطات"],
      ["Visual Director", "review", "المخرج البصري", "مراجعة الصور"],
      ["Adapter", "adapt", "منسّق المنصات", "نسخ المنصات"],
      ["Publisher", "schedule", "مسؤول النشر", "الجدولة"],
      ["Analyst", "weekly", "المحلل", "التحليل الأسبوعي"],
      ["Media Buyer", "plan", "خبير الإعلانات", "الخطة الإعلانية"],
    ],
    (agent, action, arabicAgent, arabicAction) => ({
      [`${agent} (${action})`]: `${arabicAgent} (${arabicAction})`,
      [`${agent} (${action}, {post})`]: `${arabicAgent} (${arabicAction}، {post})`,
      [`${agent} ${action}`]: `${arabicAgent} (${arabicAction})`,
    }),
  ),
  "the motion design": "تصميم الحركة",
  "the review of the motion design": "مراجعة تصميم الحركة",
  // Agents in a list: "Strategist, Copywriter and Adapter" (services/team-skills.ts).
  ...forEachOf(
    [
      ["Manager", "المدير"],
      ["Strategist", "خبير الاستراتيجية"],
      ["Copywriter", "كاتب المحتوى"],
      ["Visual Director", "المخرج البصري"],
      ["Adapter", "منسّق المنصات"],
      ["Analyst", "المحلل"],
      ["Publisher", "مسؤول النشر"],
      ["Media Buyer", "خبير الإعلانات"],
    ],
    (agent, arabic) => ({
      [`the ${agent}`]: arabic,
      [`The ${agent}`]: arabic,
      [`${agent}, {others}`]: `${arabic}، {others}`,
      [`{others} and ${agent}`]: `{others} و${arabic}`,
    }),
  ),
};

/**
 * Why a step stopped (orchestrator/escalation.ts, run-task.ts, visuals.ts, design.ts and others). The
 * server writes "{step} {what happened}"; the Arabic opens with the step, so its words never have to
 * agree with it.
 */
const stops: Dictionary = {
  ...postReasons({
    ...forEachOf(
      [
        [
          "kept returning output that breaks its contract",
          "تكررت إجابات لا تستوفي القواعد المطلوبة",
        ],
        ["refused the request", "رُفض الطلب"],
        ["ran out of output tokens", "انقطعت الإجابة لأنها تجاوزت الطول المسموح"],
        ["had its request rejected by the model provider", "رفض مزوّد النموذج الطلب"],
        [
          "was given an input that breaks its contract (a bug to report)",
          "وصلت إلى الخطوة بيانات لا تستوفي القواعد (خلل يجب الإبلاغ عنه)",
        ],
      ],
      (what, arabic) => ({
        [`{step} ${what}`]: `{step}: ${arabic}`,
        [`{step} ${what}: {reason}`]: `{step}: ${arabic}: {reason}`,
        [`{step}: the motion design ${what}`]: `{step}، تصميم الحركة: ${arabic}`,
        [`{step}: the motion design ${what}: {reason}`]: `{step}، تصميم الحركة: ${arabic}: {reason}`,
        [`{step}: the review of the motion design ${what}`]: `{step}، مراجعة تصميم الحركة: ${arabic}`,
        [`{step}: the review of the motion design ${what}: {reason}`]: `{step}، مراجعة تصميم الحركة: ${arabic}: {reason}`,
      }),
    ),
    "{step} failed after every retry: {reason}": "{step}: تعذّر التنفيذ بعد كل المحاولات: {reason}",
    "{step} was stuck for more than 15 minutes twice and has been stopped":
      "{step}: توقفت الخطوة أكثر من 15 دقيقة مرتين، فتم إيقافها",
    "{step} has no copy to adapt": "{step}: لا يوجد نص لتجهيزه للمنصات",
    "{step} has no copy to direct": "{step}: لا يوجد نص لتخطيط لقطاته",
    "{step} has no copy to review": "{step}: لا يوجد نص لمراجعته",
    "{step} has no rendered take to cut the platform frames from":
      "{step}: لا توجد محاولة جاهزة تُؤخذ منها إطارات المنصات",
    "{step} had take {version} of {shot} refused by the {provider} provider ({reason})":
      "{step}: رفض مزوّد الصور {provider} المحاولة {version} للّقطة {shot} ({reason})",
    "{step} couldn't get take {version} of {shot} rendered by the {provider} provider ({reason})":
      "{step}: تعذّر توليد المحاولة {version} للّقطة {shot} لدى المزوّد {provider} ({reason})",
    "{step} couldn't review take {version} of {shot}: {reason}":
      "{step}: تعذّرت مراجعة المحاولة {version} للّقطة {shot}: {reason}",
    "{step} says take {version} of {shot} is still weak after 1 regeneration ({score}/10)":
      "{step}: ما زالت المحاولة {version} للّقطة {shot} ضعيفة بعد إعادة توليد واحدة ({score}/10)",
    "{step} says take {version} of {shot} is still weak after 1 regeneration ({score}/10: {reason})":
      "{step}: ما زالت المحاولة {version} للّقطة {shot} ضعيفة بعد إعادة توليد واحدة ({score}/10: {reason})",
    "{step} says take {version} of {shot} is still weak after {count} regenerations ({score}/10)":
      "{step}: ما زالت المحاولة {version} للّقطة {shot} ضعيفة رغم إعادة التوليد (مرات الإعادة: {count}، التقييم: {score}/10)",
    "{step} says take {version} of {shot} is still weak after {count} regenerations ({score}/10: {reason})":
      "{step}: ما زالت المحاولة {version} للّقطة {shot} ضعيفة رغم إعادة التوليد (مرات الإعادة: {count}، التقييم: {score}/10): {reason}",
    "{step} says the design of {post} is still weak after 1 iteration ({score}/10)":
      "{step}: ما زال تصميم {post} ضعيفًا بعد تعديل واحد ({score}/10)",
    "{step} says the design of {post} is still weak after 1 iteration ({score}/10: {reason})":
      "{step}: ما زال تصميم {post} ضعيفًا بعد تعديل واحد ({score}/10: {reason})",
    "{step} says the design of {post} is still weak after {count} iterations ({score}/10)":
      "{step}: ما زال تصميم {post} ضعيفًا رغم التعديلات (عددها: {count}، التقييم: {score}/10)",
    "{step} says the design of {post} is still weak after {count} iterations ({score}/10: {reason})":
      "{step}: ما زال تصميم {post} ضعيفًا رغم التعديلات (عددها: {count}، التقييم: {score}/10): {reason}",
    "{step} couldn't assemble the {platform} video of {post} ({reason})":
      "{step}: تعذّر دمج مشاهد فيديو {platform} للمنشور {post} ({reason})",
    "{step} couldn't assemble the {platform} video of {post}: {reason}":
      "{step}: تعذّر دمج مشاهد فيديو {platform} للمنشور {post}: {reason}",
    "{step} couldn't render the {platform} {aspect} frame {position} of {post} ({reason})":
      "{step}: تعذّر توليد الإطار {position} بنسبة {aspect} على {platform} للمنشور {post} ({reason})",
    "{step} couldn't render a platform frame ({reason})":
      "{step}: تعذّر توليد أحد إطارات المنصات ({reason})",
    "{step} can't send {post} for approval: {reason}":
      "{step}: لا يمكن إرسال {post} للموافقة: {reason}",
    "{step} needs a human": "{step}: بحاجة إلى شخص",
    // An alert with no task behind it keeps the post as it was.
    "{what}. The post keeps its current take; regenerate it again from the Vault":
      "{what}. يبقى المنشور على محاولته الحالية. أعد توليدها من إنمو لاب",
    "{what} after a take was replaced. The post keeps its previous frames and design":
      "{what}. حدث هذا بعد استبدال محاولة، ويبقى المنشور على إطاراته وتصميمه السابقين",
    "{what} after its copy was edited. The post keeps its previous frames and design":
      "{what}. حدث هذا بعد تعديل النص، ويبقى المنشور على إطاراته وتصميمه السابقين",
    "{what} after they fell out of step with it. The post keeps its previous frames and design":
      "{what}. حدث هذا لأن الإطارات لم تعد تطابق المنشور، ويبقى على إطاراته وتصميمه السابقين",
  }),
  "{text} It needs a human: accept the best take or retry it from the task list.":
    "{text} الأمر بحاجة إلى شخص: اقبل أفضل محاولة أو أعد التشغيل من قائمة المهام.",
  "{text} It needs a human: retry it from the task list once the cause is fixed.":
    "{text} الأمر بحاجة إلى شخص: أعد التشغيل من قائمة المهام بعد حل السبب.",
  "{step} stalled for more than {minutes} minutes and was re-queued once; it is stopped if it stalls again.":
    "{step}: توقفت الخطوة أكثر من {minutes} دقيقة وأُعيد تشغيلها مرة. إن توقفت مجددًا فسيتم إيقافها.",
  "Stalled for more than 15 minutes; re-queued once by the sweeper.":
    "توقفت الخطوة أكثر من 15 دقيقة، وأعاد الفحص الدوري تشغيلها مرة.",

  // Why, inside the sentences above.
  ...reasons({
    "the copy still uses banned words ({words})": "ما زال النص يحتوي على كلمات محظورة ({words})",
    "a platform won't publish its caption ({reason})": "الكابشن لا تقبله إحدى المنصات ({reason})",
    "a platform won't take its video ({reason})": "الفيديو لا تقبله إحدى المنصات ({reason})",
    "its takes don't match the copy's scenes or slides ({reason})":
      "محاولاته لا تطابق مشاهد النص أو شرائحه ({reason})",
    'Banned term "{word}"': "الكلمة المحظورة «{word}»",
    'Uses the banned term "{word}" ("{match}").': "يحتوي على الكلمة المحظورة «{word}» («{match}»).",
    "found by the sweeper after its hand-off was lost": "اكتشفه الفحص الدوري بعد ضياع الإشعار به",
    "found failed by the sweeper after its hand-off was lost":
      "اكتشف الفحص الدوري تعذّره بعد ضياع الإشعار به",
    "the provider refused it: {reason}": "رفضه المزوّد: {reason}",
    "storing the render failed: {reason}": "تعذّر حفظ الناتج: {reason}",
    "submitting it failed after every retry: {reason}": "تعذّر إرساله بعد كل المحاولات: {reason}",
    "the take has no shot to render": "لا توجد لقطة لتوليدها",
    "the provider stayed at its limit of {count} renders at once for too long":
      "بقي المزوّد طويلًا عند حده الأقصى من عمليات التوليد المتزامنة ({count})",
    "the render didn't finish after {count} polls": "لم يكتمل التوليد رغم التحقق منه {count} مرة",
    "the provider reported a failure": "أبلغ المزوّد عن تعذّر التوليد",
    "the provider refused the content": "رفض المزوّد المحتوى",
    "the provider returned no file": "لم يرسل المزوّد أي ملف",
    "its render stopped reporting progress": "انقطعت أخبار عملية التوليد",
    "the provider returned no still frame to review": "لم يرسل المزوّد صورة ثابتة للمراجعة",
    "its file is missing from storage": "ملفه غير موجود في التخزين",
    "its file can't be decoded ({reason})": "تعذّرت قراءة ملفه ({reason})",
    "regenerating it failed after every retry: {reason}":
      "تعذّرت إعادة توليده بعد كل المحاولات: {reason}",
    "rendering it failed after every retry: {reason}": "تعذّر توليده بعد كل المحاولات: {reason}",
    "storing it failed after every retry: {reason}": "تعذّر حفظه بعد كل المحاولات: {reason}",
    "gave up after every retry: {reason}": "توقفت المحاولات دون نجاح: {reason}",
    "its master take no longer exists": "لم تعد المحاولة الأصلية موجودة",
    "its master {id} has no still to cut from":
      "لا توجد للمحاولة الأصلية {id} صورة ثابتة يُؤخذ منها الإطار",
    "its master's file {file} is missing from storage":
      "ملف المحاولة الأصلية {file} غير موجود في التخزين",
    "the master take of frame {position} is no longer rendered":
      "لم تعد المحاولة الأصلية للإطار {position} متاحة",
    "scene {position} of the script has no length": "لا مدة للمشهد {position} في السيناريو",
    "the post kept changing while its frames were planned again":
      "استمر المنشور في التغيّر أثناء إعادة تجهيز إطاراته",
    "the post has no rendered take to cut them from": "لا توجد للمنشور محاولة جاهزة تُؤخذ منها",
    "no platform of the post takes its type": "لا تقبل أي من منصات المنشور نوعه",
    "its job was lost twice, most likely to a restart while it ran":
      "ضاعت العملية مرتين، على الأرجح بسبب إعادة تشغيل الخادم أثناء تنفيذها",

    // packages/providers: pictures and video
    "Higgsfield's content filter rejected the render (nsfw)":
      "رفض فلتر المحتوى لدى Higgsfield هذا التوليد (nsfw)",
    "Higgsfield failed to render the request": "تعذّر التوليد لدى Higgsfield",
    "Higgsfield completed the request without any output": "أنهى Higgsfield الطلب دون أي ناتج",
    "The Higgsfield request was cancelled": "أُلغي الطلب لدى Higgsfield",
    "Higgsfield has no request {id}": "لا يوجد لدى Higgsfield طلب بالرقم {id}",
    "Higgsfield upload failed: the reference photo didn't send":
      "تعذّر رفع الصورة المرجعية إلى Higgsfield",
    "Higgsfield {operation} timed out after {time} ms":
      "لم يرد Higgsfield على {operation} خلال {time} مللي ثانية",
    "Higgsfield {operation} failed: {reason}": "تعذّر الطلب {operation} لدى Higgsfield: {reason}",
    "Higgsfield {operation} answered {status}": "ردّ Higgsfield على {operation} برمز {status}",
    "Higgsfield cannot render {kind}: {setting} is not set":
      "لا يمكن توليد {kind} لدى Higgsfield: الإعداد {setting} غير مضبوط",
    "The render is larger than {size} bytes; it wasn't downloaded":
      "حجم الناتج أكبر من {size} بايت، فلم يُنزَّل",
    "Downloading the render failed with HTTP {status}": "تعذّر تنزيل الناتج (HTTP {status})",
    "Downloading the render timed out after {time} ms":
      "لم يكتمل تنزيل الناتج خلال {time} مللي ثانية",
    "The master can't be decoded as an image: {reason}": "تعذّرت قراءة الأصل كصورة: {reason}",
    "The clip of scene {position} has no file": "لا يوجد ملف لمقطع المشهد {position}",
    "The clip of scene {position} has no length ({length}s)":
      "لا مدة لمقطع المشهد {position} \u200f({length})",
    "A video variant needs at least one clip": "يحتاج الفيديو إلى مقطع واحد على الأقل",
    "Remotion timed out after {time} ms": "لم يكتمل العمل في Remotion خلال {time} مللي ثانية",
    "Remotion could not render the reel: {reason}": "تعذّر توليد الريل في Remotion: {reason}",
    "Remotion failed: {reason}": "تعذّر العمل في Remotion: {reason}",
    "ffmpeg exited with {code}": "توقف ffmpeg برمز {code}",
    "ffmpeg timed out after {time} ms while assembling the video":
      "لم يكتمل دمج مشاهد الفيديو في ffmpeg خلال {time} مللي ثانية",
    "ffmpeg exited with {code} while assembling the video":
      "توقف ffmpeg برمز {code} أثناء دمج مشاهد الفيديو",
    "ffmpeg exited with {code} while assembling the video: {reason}":
      "توقف ffmpeg برمز {code} أثناء دمج مشاهد الفيديو: {reason}",
    "ffmpeg was killed by {signal} while assembling the video":
      "أُوقف ffmpeg \u200f({signal}) أثناء دمج مشاهد الفيديو",
    "FFMPEG_PATH {path} was not found": "لم نجد ffmpeg في المسار {path} \u200f(FFMPEG_PATH)",
    "FFMPEG_PATH {path} is not executable":
      "لا يمكن تشغيل ffmpeg من المسار {path} \u200f(FFMPEG_PATH)",
    "The clip of scene {position} ({file}) is not in storage":
      "مقطع المشهد {position} \u200f({file}) غير موجود في التخزين",
    "Could not read the clip of scene {position} from storage: {reason}":
      "تعذّرت قراءة مقطع المشهد {position} من التخزين: {reason}",
    "Downloading the clip of scene {position} answered {status}":
      "تعذّر تنزيل مقطع المشهد {position} \u200f({status})",
    "Remotion finished but wrote no {file}": "أنهى Remotion العمل دون كتابة الملف {file}",
    "Could not store {file}: {reason}": "تعذّر حفظ {file}: {reason}",
    "Could not download the clip of scene {position}: {reason}":
      "تعذّر تنزيل مقطع المشهد {position}: {reason}",

    // packages/agents/src/runner.ts: what the model provider did
    "The model provider rejected the request: {reason}": "رفض مزوّد النموذج الطلب: {reason}",
    "The model call failed: {reason}": "تعذّر الاتصال بالنموذج: {reason}",
    "The reply was cut off at max_tokens ({count}) before the JSON was complete.":
      "انقطع الرد عند الحد الأقصى للطول (max_tokens: {count}) قبل أن يكتمل.",
    "The reply was cut off: the model's context window is full.":
      "انقطع الرد لأن ما أُرسل إلى النموذج بلغ أقصى حجم يتسع له.",
    "The reply is not valid JSON ({reason}). Reply with exactly one JSON object and nothing else.":
      "الرد ليس بصيغة JSON صالحة ({reason}). المطلوب كائن JSON واحد دون أي إضافة.",
  }),

  // render-outcomes.ts, variants.ts, variant-video.ts: alerts with no task behind them
  "Take {version} of {shot} was refused: {reason}":
    "رُفضت المحاولة {version} للّقطة {shot}: {reason}",
  "Take {version} of {shot} failed: {reason}": "تعذّرت المحاولة {version} للّقطة {shot}: {reason}",
  ...forEachOf(
    [
      ["a take was replaced", "استبدال محاولة"],
      ["its copy was edited", "تعديل النص"],
      ["they fell out of step with it", "اختلافها عن المنشور"],
    ],
    (why, arabic) => ({
      [`The Adapter couldn't cut {post}'s platform frames again after ${why}: {reason}. It will be tried again, and the post waits for it.`]: `لم يتمكن منسّق المنصات من إعادة تجهيز إطارات {post} للمنصات بعد ${arabic}: {reason}. ستُعاد المحاولة، وينتظرها المنشور.`,
      [`The Adapter couldn't cut {post}'s platform frames again after ${why}: {reason}. The post keeps its previous frames.`]: `لم يتمكن منسّق المنصات من إعادة تجهيز إطارات {post} للمنصات بعد ${arabic}: {reason}. يبقى المنشور على إطاراته السابقة.`,
    }),
  ),
  "A video was left as its first clip because it couldn't be put together: {reason}":
    "بقي أحد الفيديوهات على مقطعه الأول لأن دمج مشاهده تعذّر: {reason}",
};

/** The rest of the alerts: services/dashboard/alerts.ts, publishing/client-hold.ts, learning. */
const alerts: Dictionary = {
  "it failed": "تعذّر تنفيذه",
  "it needs a human": "بحاجة إلى شخص",
  "it hit a problem": "توقف بسبب مشكلة",
  "p{number}: it failed.": "p{number}: تعذّر تنفيذه.",
  "p{number}: it needs a human.": "p{number}: بحاجة إلى شخص.",
  ...reasons({
    "Publishing {post} on {platform} failed: {reason}.":
      "تعذّر نشر {post} على {platform}: {reason}.",
    "Held back {post} on {platform}: {reason}.": "أُوقف نشر {post} على {platform}: {reason}.",
    "Metrics for {post} on {platform} can't be read, so the post can't be scored: {reason}.":
      "لا يمكن قراءة أرقام {post} على {platform}، فلا يمكن تقييم المنشور: {reason}.",
  }),
  "Publishing {post} on {platform} failed: no reason was recorded.":
    "تعذّر نشر {post} على {platform}، ولم يُسجَّل السبب.",
  "Publishing failed": "تعذّر النشر",
  "no reason was recorded": "لم يُسجَّل السبب",

  // publishing/client-hold.ts: the post's own note, and the Publisher's in the chat
  ...reasons({
    "p{number} was taken off the schedule: the client asked for changes. Their words are under the post; send them on or set them aside.":
      "أُزيل p{number} من الجدول: طلب العميل تعديلات. كلامه تحت المنشور، فأرسله إلى الوكلاء أو نحِّه جانبًا.",
    "p{number}'s approval is open again: the client asked for changes. Their words are under the post; send them on or set them aside.":
      "فُتحت الموافقة على p{number} من جديد: طلب العميل تعديلات. كلامه تحت المنشور، فأرسله إلى الوكلاء أو نحِّه جانبًا.",
    "p{number} was taken off the schedule: the client now requires its approval and hasn't approved this version.":
      "أُزيل p{number} من الجدول: أصبح النشر يتطلب موافقة العميل، ولم يوافق على هذه النسخة.",
    "p{number} was taken off the schedule: the client hasn't approved this version.":
      "أُزيل p{number} من الجدول: لم يوافق العميل على هذه النسخة.",
    "p{number} was taken off the schedule: the client hasn't approved this version yet.":
      "أُزيل p{number} من الجدول: لم يوافق العميل على هذه النسخة بعد.",
    "p{number} was taken off the schedule: the client asked for changes, and the team sent their note on to the agents.":
      "أُزيل p{number} من الجدول: طلب العميل تعديلات، وأرسل الفريق ملاحظته إلى الوكلاء.",
    "p{number} went back to the agents: the client asked for changes, and the team sent their note on.":
      "عاد p{number} إلى الوكلاء: طلب العميل تعديلات، وأرسل الفريق ملاحظته.",
  }),
  // services/dashboard/alerts.ts: a post held back, and where it stands now
  ...forEachOf(
    [
      ["", ""],
      [
        " It's back with the agents and comes round for approval again.",
        " عاد إلى الوكلاء، وسيصل إلى الموافقة من جديد.",
      ],
      [" Its approval is open again.", " الموافقة عليه مفتوحة من جديد."],
      [
        " Edit the copy to drop them; that reopens its approval.",
        " عدّل النص لإزالتها، وسيفتح ذلك الموافقة من جديد.",
      ],
      [
        " Approve it again to put it back on the schedule.",
        " وافق عليه مجددًا لإعادته إلى الجدول.",
      ],
    ],
    (next, arabic) => ({
      [`p{number} was taken off the schedule: the client asked for changes.${next}`]: `أُزيل p{number} من الجدول: طلب العميل تعديلات.${arabic}`,
      [`p{number} was held back at publish time: the content uses the client's banned words.${next}`]: `أُوقف p{number} عند موعد نشره: يحتوي على كلمات يحظرها العميل.${arabic}`,
      [`p{number} was held back at publish time: the content changed after it was approved.${next}`]: `أُوقف p{number} عند موعد نشره: تغيّر محتواه بعد الموافقة عليه.${arabic}`,
      [`p{number} was held back at publish time: its approval no longer stood.${next}`]: `أُوقف p{number} عند موعد نشره: لم تعد الموافقة عليه سارية.${arabic}`,
    }),
  ),

  // learning/metrics-failures.ts, learning/analyst.ts
  "the read kept failing ({reason}); ENMO tries again":
    "تعذّرت القراءة أكثر من مرة ({reason})، وستُعاد المحاولة",
  ...perPlatform({
    "{platform} refused the read: the account's token lacks {permissions}; reconnect the account and grant it":
      "رفض {platform} القراءة: ربط الحساب تنقصه الصلاحية {permissions}. أعد ربط الحساب وامنحها",
    "{platform} no longer has the post; it may have been deleted there":
      "لم يعد المنشور موجودًا على {platform}، فربما حُذف من هناك",
    "{platform} refused the read ({reason})": "رفض {platform} القراءة ({reason})",
    "{platform} kept failing ({reason}); ENMO tries again":
      "تعذّرت القراءة من {platform} أكثر من مرة ({reason})، وستُعاد المحاولة",
  }),
  'TikTok has no public video "{id}" to read metrics for: a post that went out SELF_ONLY has none':
    "لا يوجد على تيك توك فيديو عام «{id}» لقراءة أرقامه: المنشور بخصوصية SELF_ONLY لا أرقام له",
  "TikTok reports no video {id} on this account (deleted, or not the account's)":
    "لا يوجد الفيديو {id} على حساب تيك توك هذا (حُذف أو ليس من هذا الحساب)",
  "Reading {platform} metrics needs the account the post went out through":
    "قراءة الأرقام من {platform} تحتاج إلى الحساب الذي نُشر المنشور عبره",
  "Reading Meta metrics failed: {reason}": "تعذّرت قراءة الأرقام من ميتا: {reason}",
  "Reading TikTok metrics failed: {reason}": "تعذّرت قراءة الأرقام من تيك توك: {reason}",
  ...forEachOf(
    [
      ["went live", "المنشور منها"],
      ["were scored", "المقيَّم منها"],
    ],
    (what, arabic) =>
      inRow({
        [`Only {count} posts ${what} in the week of {date}; the Analyst needs at least {least} scored posts.`]: `منشورات أسبوع {date} لا تكفي للتحليل (${arabic}: {count}). يحتاج المحلل إلى {least} منشورات مقيَّمة على الأقل.`,
        [`Only 1 post ${what} in the week of {date}; the Analyst needs at least {least} scored posts.`]: `منشورات أسبوع {date} لا تكفي للتحليل (${arabic}: 1). يحتاج المحلل إلى {least} منشورات مقيَّمة على الأقل.`,
      }),
  ),
  ...inRow({ "The week of {date} hasn't started yet.": "لم يبدأ أسبوع {date} بعد." }),
  "The Analyst reads the week of {date} again, with the posts scored since its report.":
    "سيقرأ المحلل أسبوع {date} من جديد مع المنشورات التي قُيّمت بعد تقريره.",
  "The daily token budget is spent ({used}/{most} tokens on {day}); the Analyst reads the week of {date} after UTC midnight.":
    "استُهلكت حصة التوكن اليومية ({used}/{most} في {day}). سيقرأ المحلل أسبوع {date} بعد منتصف الليل بتوقيت UTC.",
  "The Analyst couldn't write a valid report for the week of {date} ({code}): {reason} A manager can ask for the analysis again.":
    "لم يتمكن المحلل من كتابة تقرير صالح لأسبوع {date} \u200f({code}): {reason} يمكن لأحد المديرين طلب التحليل من جديد.",
  "The client is archived or no longer exists.": "العميل مؤرشف أو لم يعد موجودًا.",
  "The weekly analysis of the week of {date} failed on every try ({reason}). A manager can ask for the analysis again.":
    "تعذّر تحليل أسبوع {date} في كل المحاولات ({reason}). يمكن لأحد المديرين طلب التحليل من جديد.",

  // The daily token budget
  "Daily token budget reached ({used}/{most} tokens on {day}). Agent work resumes after UTC midnight.":
    "استُهلكت حصة التوكن اليومية ({used}/{most} في {day}). يعود الوكلاء إلى العمل بعد منتصف الليل بتوقيت UTC.",
  "Daily token budget reached on {day}; the Manager resumes after UTC midnight.":
    "استُهلكت حصة التوكن اليومية في {day}. يعود المدير إلى العمل بعد منتصف الليل بتوقيت UTC.",
  "Daily token budget reached for {day}: {used}/{most} tokens":
    "استُهلكت حصة التوكن ليوم {day}: \u200f{used}/{most}",
  "Today's token budget is spent ({used}/{most} tokens). Agent work resumes after UTC midnight.":
    "استُهلكت حصة التوكن لهذا اليوم ({used}/{most}). يعود الوكلاء إلى العمل بعد منتصف الليل بتوقيت UTC.",
  "Today's token budget is spent ({used}/{most} tokens). 1 task waits for the reset at UTC midnight.":
    "استُهلكت حصة التوكن لهذا اليوم ({used}/{most}). تنتظر مهمة واحدة تجدد الحصة عند منتصف الليل بتوقيت UTC.",
  "Today's token budget is spent ({used}/{most} tokens). {count} tasks wait for the reset at UTC midnight.":
    {
      two: "استُهلكت حصة التوكن لهذا اليوم ({used}/{most}). تنتظر مهمتان تجدد الحصة عند منتصف الليل بتوقيت UTC.",
      few: "استُهلكت حصة التوكن لهذا اليوم ({used}/{most}). تنتظر {count} مهام تجدد الحصة عند منتصف الليل بتوقيت UTC.",
      other:
        "استُهلكت حصة التوكن لهذا اليوم ({used}/{most}). تنتظر {count} مهمة تجدد الحصة عند منتصف الليل بتوقيت UTC.",
    },
  "1 task waits on the daily token budget; the sweeper re-queues them now that there is room.":
    "تنتظر مهمة واحدة حصة التوكن اليومية. أصبحت الحصة متاحة، وسيعيد الفحص الدوري تشغيلها.",
  "{count} tasks wait on the daily token budget; the sweeper re-queues them now that there is room.":
    {
      two: "تنتظر مهمتان حصة التوكن اليومية. أصبحت الحصة متاحة، وسيعيد الفحص الدوري تشغيلهما.",
      few: "تنتظر {count} مهام حصة التوكن اليومية. أصبحت الحصة متاحة، وسيعيد الفحص الدوري تشغيلها.",
      other:
        "تنتظر {count} مهمة حصة التوكن اليومية. أصبحت الحصة متاحة، وسيعيد الفحص الدوري تشغيلها.",
    },
  "{platform} post p{number} is at {times} times the account's usual engagement ({rate} against {usual}).":
    "تفاعل المنشور p{number} على {platform} يعادل {times}× التفاعل المعتاد للحساب ({rate} مقابل {usual}).",
};

/** The lines of a list the Publisher writes: "- Instagram: Tue 6 Jan 18:00. The reason" (schedule.ts). */
const scheduleLines: Dictionary = lines(
  perPlatform({
    "{platform}: {day} {date} {month} {time}. {reason}":
      "{platform}: {day} {date} {month} {time}. {reason}",
    "{platform}: {day} {date} {month} {time} [dry run]. {reason}":
      "{platform}: {day} {date} {month} {time} [نشر تجريبي]. {reason}",
    "{platform}: {day} {date} {month} {time} [dry run: no {platform} account connected]. {reason}":
      "{platform}: {day} {date} {month} {time} [نشر تجريبي: لا يوجد حساب {platform} مرتبط]. {reason}",
    "{platform}: {problem}.": "{platform}: {problem}.",
  }),
  "- ",
);

/** What the system itself writes in a campaign's chat, signed by an agent. */
const chatNotes: Dictionary = {
  // publishing/schedule.ts, publishing/outcomes.ts: the Publisher
  ...scheduleLines,
  "Suggested times for {post} ({zone}), waiting for approval in the publishing plan:\n{list}":
    "أوقات مقترحة للمنشور {post} \u200f({zone})، بانتظار الموافقة في خطة النشر:\n{list}",
  "Scheduled {post} ({zone}):\n{list}": "جُدول {post} \u200f({zone}):\n{list}",
  "Not scheduled:\n{list}": "لم يُجدول:\n{list}",
  "Couldn't schedule {post}:\n{list}": "تعذّرت جدولة {post}:\n{list}",
  "p{number} is live.": "تم نشر p{number}.",
  "p{number} is live.\n{links}": "تم نشر p{number}.\n{links}",
  ...lines(
    perPlatform({
      "{platform}: https://{link}": "{platform}: https://{link}",
      "{platform}: https://{link} (dry run)": "{platform}: https://{link} (نشر تجريبي)",
    }),
    "",
  ),
  ...perPlatform({
    "{post} on {platform}: TikTok hasn't made the post public yet (it may still be in moderation), so the link opens the creator's profile.":
      "{post} على {platform}: لم يُظهر تيك توك المنشور للعامة بعد (ربما ما زال قيد المراجعة لديه)، لذلك يفتح الرابط صفحة الحساب.",
    "{post} on {platform}: Posted SELF_ONLY (only the creator can see it) until TikTok audits the app, so the link opens the creator's profile.":
      "{post} على {platform}: نُشر بخصوصية SELF_ONLY (لا يراه إلا صاحب الحساب) حتى يراجع تيك توك التطبيق، لذلك يفتح الرابط صفحة الحساب.",
  }),
  "I couldn't publish {post} on {platform}: {reason}. Retry it from the calendar once that's sorted.":
    "تعذّر نشر {post} على {platform}: {reason}. أعد المحاولة من التقويم بعد حل ذلك.",
  ...reasons({
    "I held back {post} on {platform}: {reason}.": "أوقفت نشر {post} على {platform}: {reason}.",
  }),
  "I held back {post} on {platform}: {reason}. It's back with the Copywriter.":
    "أوقفت نشر {post} على {platform}: {reason}. عاد إلى كاتب المحتوى.",
  "I held back {post} on {platform}: {reason}. Its approval is open again.":
    "أوقفت نشر {post} على {platform}: {reason}. الموافقة عليه مفتوحة من جديد.",
  "I held back {post} on {platform}: {reason}. Edit the copy to drop them; that reopens its approval.":
    "أوقفت نشر {post} على {platform}: {reason}. عدّل النص لإزالتها، وسيفتح ذلك الموافقة من جديد.",
  ...inRow({
    "{name} approved the time for {post} on {platform}: {day} {date} {month} {time} ({zone}).":
      "تمت الموافقة على وقت {post} على {platform} من {name}: {day} {date} {month} {time} \u200f({zone}).",
  }),
  "It goes out as a test run.": "سيُنشر نشرًا تجريبيًا.",

  // publishing/banned-note.ts: what the Copywriter is told, under the post's revision
  'The client has banned "{word}", and the post uses it in {place}. Rewrite that without it; the whole post is checked again before it goes out.':
    "حظر العميل كلمة «{word}»، وهي مستخدمة في {place}. أعد صياغته من دونها، وسيُراجع المنشور كله قبل نشره.",
  'The client has banned "{word}", and the post uses it in {places} and {last}. Rewrite those without it; the whole post is checked again before it goes out.':
    "حظر العميل كلمة «{word}»، وهي مستخدمة في {places} و{last}. أعد صياغتها من دونها، وسيُراجع المنشور كله قبل نشره.",
  'The client has banned "{word}" and "{second}": "{same}" is used in {place}; "{other}" is used in {otherPlace}. Rewrite those without them; the whole post is checked again before it goes out.':
    "حظر العميل الكلمتين «{word}» و«{second}». «{same}» مستخدمة في {place}؛ و«{other}» مستخدمة في {otherPlace}. أعد الصياغة من دونهما، وسيُراجع المنشور كله قبل نشره.",
  "{problem}. Rewrite the copy without them.": "{problem}. أعد كتابة النص من دونها.",
  ...forEachOf(
    [
      ["the caption", "الكابشن"],
      ["the hook", "الافتتاحية"],
      ["the on-screen text", "النص على الشاشة"],
      ["the call to action", "الدعوة إلى التفاعل"],
      ["the alt text", "النص البديل"],
      ["the copy", "النص"],
      ["the Instagram caption", "كابشن إنستغرام"],
      ["the Facebook caption", "كابشن فيسبوك"],
      ["the TikTok caption", "كابشن تيك توك"],
      ["scene {position}'s voiceover", "التعليق الصوتي في المشهد {position}"],
      ["scene {position}'s on-screen text", "النص على الشاشة في المشهد {position}"],
      ["scene {position}'s visual note", "الملاحظة البصرية في المشهد {position}"],
      ["slide {position}'s headline", "عنوان الشريحة {position}"],
      ["slide {position}'s body", "نص الشريحة {position}"],
      ["hashtag {position}", "الهاشتاغ {position}"],
    ],
    (place, arabic) => ({
      [place]: arabic,
      [`${place}, {others}`]: `${arabic}، {others}`,
      [`{others} and ${place}`]: `{others} و${arabic}`,
    }),
  ),

  // orchestrator/manager-report.ts: the Manager's report, part by part
  "{news}\n\nFrom you:\n{asks}\n\nAlso:\n{notes}":
    "{news}\n\nالمطلوب منك:\n{asks}\n\nأيضًا:\n{notes}",
  "{news}\n\nFrom you:\n{asks}": "{news}\n\nالمطلوب منك:\n{asks}",
  ...forEachOf(
    [
      ["- Still being made: {posts}.", "- ما زال قيد التنفيذ: {posts}."],
      ["- Still being made: {posts} and {last}.", "- ما زال قيد التنفيذ: {posts} و{last}."],
    ],
    (making, arabic) =>
      reasons({
        [`{news}\n\nAlso:\n${making}`]: `{news}\n\nأيضًا:\n${arabic}`,
        [`{news}\n\nAlso:\n${making}\n- 1 step is on hold until that is sorted.`]: `{news}\n\nأيضًا:\n${arabic}\n- خطوة واحدة متوقفة حتى يُحل ذلك.`,
        [`{news}\n\nAlso:\n${making}\n- {count} steps are on hold until that is sorted.`]: `{news}\n\nأيضًا:\n${arabic}\n- خطوات متوقفة حتى يُحل ذلك: {count}.`,
      }),
  ),
  ...reasons({
    "{news}\n\nAlso:\n- 1 step is on hold until that is sorted.":
      "{news}\n\nأيضًا:\n- خطوة واحدة متوقفة حتى يُحل ذلك.",
    "{news}\n\nAlso:\n- {count} steps are on hold until that is sorted.":
      "{news}\n\nأيضًا:\n- خطوات متوقفة حتى يُحل ذلك: {count}.",
  }),
  "Nothing new is ready yet.": "لا جديد جاهز بعد.",
  ...inRow({
    "Done: all {count} posts are ready for you.": {
      two: "تم: المنشوران جاهزان لك.",
      few: "تم: المنشورات كلها جاهزة لك ({count}).",
      other: "تم: المنشورات كلها جاهزة لك ({count}).",
    },
    "Done: {post} is ready for you.": "تم: {post} جاهز لك.",
    "Done: {posts} and {last} are ready for you.": "تم: {posts} و{last} جاهزة لك.",
  }),
  "p{number} is drafted, with stand-in visuals.": "اكتملت مسودة p{number} بصور مؤقتة.",
  "p{first} and {last} are drafted, with stand-in visuals.":
    "اكتملت مسودات p{first} و{last} بصور مؤقتة.",
  ...lines(
    reasons({
      "Approve or change {post}.": "راجع {post}: وافق عليه أو اطلب تعديله.",
      "Approve or change {posts} and {last}.": "راجع {posts} و{last}: وافق عليها أو اطلب تعديلها.",
      "Request changes on {post}: the visuals are placeholders, so they can't be approved.":
        "اطلب تعديلات على {post}: صوره مؤقتة، فلا يمكن الموافقة عليها.",
      "Request changes on {posts} and {last}: the visuals are placeholders, so they can't be approved.":
        "اطلب تعديلات على {posts} و{last}: صورها مؤقتة، فلا يمكن الموافقة عليها.",
      "Look at {post}: they got stuck.": "ألقِ نظرة على {post}: توقف العمل عليه.",
      "Look at {posts} and {last}: they got stuck.":
        "ألقِ نظرة على {posts} و{last}: توقف العمل عليها.",
      "Look at {post}: {reason}.": "ألقِ نظرة على {post}: {reason}.",
    }),
    "{position}. ",
  ),
  ...lines(
    reasons({
      "Still being made: {posts}.": "ما زال قيد التنفيذ: {posts}.",
      "Still being made: {posts} and {last}.": "ما زال قيد التنفيذ: {posts} و{last}.",
      "1 step is on hold until that is sorted.": "خطوة واحدة متوقفة حتى يُحل ذلك.",
      "{count} steps are on hold until that is sorted.": {
        two: "خطوتان متوقفتان حتى يُحل ذلك.",
        few: "{count} خطوات متوقفة حتى يُحل ذلك.",
        other: "{count} خطوة متوقفة حتى يُحل ذلك.",
      },
    }),
    "- ",
  ),

  // orchestrator/progress.ts: a batch of work that ended
  ...forEachOf(
    [
      ["Strategist", "خبير الاستراتيجية", "angles and hooks are set", "حُددت الزوايا والافتتاحيات"],
      ["Copywriter", "كاتب المحتوى", "copy drafted", "كُتبت النصوص"],
      ["Visual Director", "المخرج البصري", "visuals rendered", "اكتمل توليد الصور والفيديو"],
      ["Adapter", "منسّق المنصات", "platform variants ready", "نسخ المنصات جاهزة"],
      ["Manager", "المدير", "QA complete", "اكتملت مراجعة الجودة"],
      ["Analyst", "المحلل", "analysis complete", "اكتمل التحليل"],
      ["Publisher", "مسؤول النشر", "slots scheduled", "حُجزت المواعيد"],
      ["Media Buyer", "خبير الإعلانات", "media plan drafted", "كُتبت الخطة الإعلانية"],
    ],
    (agent, arabicAgent, done, arabicDone) => ({
      [`${agent} ✓ {part} — ${done}.`]: `${arabicAgent} ✓ {part} · ${arabicDone}.`,
      [`${agent} {part} — ${done} for {done} of {total}.`]: `${arabicAgent} {part} · ${arabicDone} ({done} من {total}).`,
      [`${agent} {part} — ${done} for {done} of {total}. {notes}`]: `${arabicAgent} {part} · ${arabicDone} ({done} من {total}). {notes}`,
      [`${agent} {part} — nothing finished.`]: `${arabicAgent} {part} · لم يكتمل شيء.`,
      [`${agent} {part} — nothing finished. {notes}`]: `${arabicAgent} {part} · لم يكتمل شيء. {notes}`,
    }),
  ),
  ...inRow({
    "1 task escalated to a human.": "مهمة واحدة بحاجة إلى تدخّل شخص.",
    "{count} tasks escalated to a human.": {
      two: "مهمتان بحاجة إلى تدخّل شخص.",
      few: "{count} مهام بحاجة إلى تدخّل شخص.",
      other: "{count} مهمة بحاجة إلى تدخّل شخص.",
    },
  }),
  "1 task on hold until an escalated task is resolved.":
    "مهمة واحدة معلّقة حتى تُحل مهمة بحاجة إلى تدخّل.",
  "{count} tasks on hold until an escalated task is resolved.": {
    two: "مهمتان معلّقتان حتى تُحل مهمة بحاجة إلى تدخّل.",
    few: "{count} مهام معلّقة حتى تُحل مهمة بحاجة إلى تدخّل.",
    other: "{count} مهمة معلّقة حتى تُحل مهمة بحاجة إلى تدخّل.",
  },
  "1 step stopped and needs a person. The card in this thread says what happened.":
    "توقفت خطوة واحدة وهي بحاجة إلى شخص. البطاقة في هذه المحادثة توضّح ما حدث.",
  "{count} steps stopped and need a person. The card in this thread says what happened.": {
    two: "توقفت خطوتان وهما بحاجة إلى شخص. البطاقة في هذه المحادثة توضّح ما حدث.",
    few: "توقفت {count} خطوات وهي بحاجة إلى شخص. البطاقة في هذه المحادثة توضّح ما حدث.",
    other: "توقفت {count} خطوة وهي بحاجة إلى شخص. البطاقة في هذه المحادثة توضّح ما حدث.",
  },

  // orchestrator/agent-failure.ts, answer.ts, intake.ts, plan.ts: the Manager when a model can't answer
  "Something went wrong on my side before I could work on this, and the team has been alerted. Nothing was spent.":
    "حدث خطأ من جهتي قبل أن أبدأ العمل على هذا، وتم تنبيه الفريق. لم يُستهلك شيء.",
  "I couldn't work on this just now: the model or our systems were unavailable, even after a few retries. Send your message again and I'll pick it up.":
    "لم أتمكن من العمل على هذا الآن: كان النموذج أو أنظمتنا غير متاحة رغم عدة محاولات. أرسل رسالتك من جديد وسأتابعها.",
  "I couldn't draft the plan just now: the model or our systems were unavailable, even after a few retries. Send your request again and I'll plan it.":
    "لم أتمكن من كتابة الخطة الآن: كان النموذج أو أنظمتنا غير متاحة رغم عدة محاولات. أرسل طلبك من جديد وسأخطّط له.",
  "Today's token budget is spent ({used}/{most} tokens). I'll pick this up after UTC midnight.":
    "استُهلكت حصة التوكن لهذا اليوم ({used}/{most}). سأتابع هذا بعد منتصف الليل بتوقيت UTC.",
  "The team has used up today's AI allowance, so I can't answer right now. It resets at midnight UTC.":
    "استهلك الفريق حصة الذكاء الاصطناعي لهذا اليوم، فلا يمكنني الرد الآن. تتجدد الحصة عند منتصف الليل بتوقيت UTC.",
  "I couldn't answer just now: the model or our systems were unavailable. Ask again and I'll pick it up.":
    "لم أتمكن من الرد الآن: كان النموذج أو أنظمتنا غير متاحة. اسأل من جديد وسأتابع.",
  "I couldn't put a proper answer together for that. Try asking it another way.":
    "لم أتمكن من صياغة إجابة مناسبة لهذا. جرّب طرح السؤال بطريقة أخرى.",
  "Something went wrong on our side, so I couldn't read this brief: the AI provider refused the request. Your brief is kept. Send it again in a while, and if this message comes back, tell an admin.":
    "حدث خطأ من جهتنا فلم أتمكن من قراءة هذا البريف: رفض مزوّد الذكاء الاصطناعي الطلب. البريف محفوظ. أرسله من جديد بعد قليل، وإن تكررت هذه الرسالة فأخبر أحد المشرفين.",
  "I couldn't turn this into a brief. Tell me the client, the platforms, how many posts and the dates, and I'll take it from there.":
    "لم أتمكن من تحويل هذا إلى بريف. أخبرني بالعميل والمنصات وعدد المنشورات والتواريخ، وسأكمل من هناك.",
  "I still can't lock the brief. Tell me the client, the platforms, how many posts and the dates, and I'll take it from there.":
    "ما زلت لا أستطيع تثبيت البريف. أخبرني بالعميل والمنصات وعدد المنشورات والتواريخ، وسأكمل من هناك.",
  "Something went wrong on our side, so I couldn't draft the plan: the AI provider refused the request. The brief is kept. Ask for the plan again in a while, and if this message comes back, tell an admin.":
    "حدث خطأ من جهتنا فلم أتمكن من كتابة الخطة: رفض مزوّد الذكاء الاصطناعي الطلب. البريف محفوظ. اطلب الخطة من جديد بعد قليل، وإن تكررت هذه الرسالة فأخبر أحد المشرفين.",
  "I couldn't put together a valid plan for this brief. Reply with what to adjust (fewer posts, other dates, a different mix) and I'll plan it again.":
    "لم أتمكن من وضع خطة صالحة لهذا البريف. أخبرني بما يجب تعديله (منشورات أقل، تواريخ أخرى، توزيع مختلف) وسأعيد التخطيط.",
  "The plan I drafted doesn't fit the brief. Reply with what to adjust and I'll plan it again.":
    "الخطة التي كتبتها لا تناسب البريف. أخبرني بما يجب تعديله وسأعيد التخطيط.",
  "ENMO OS doesn't build websites, so the website is left out of this brief. For the website, please contact the ENMO team.":
    "لا يصمم ENMO OS المواقع، لذلك لم يدخل الموقع في هذا البريف. للموقع تواصل مع فريق ENMO.",
  "A logo isn't a post, so it's left out of this brief. Make it in Logo ideas, in the menu.":
    "الشعار ليس منشورًا، لذلك لم يدخل في هذا البريف. اطلبه من «أفكار الشعار» في القائمة.",

  // orchestrator/steer.ts: changes asked for in the chat, one sentence for each post
  "I couldn't work out what you meant, so nothing changed. Try naming the post, like: p1, shorter caption.":
    "لم أفهم المقصود، فلم يتغير شيء. جرّب ذكر المنشور، مثل: p1، كابشن أقصر.",
  "Something went wrong on our side, so I couldn't read that and nothing changed. Please send it again in a moment.":
    "حدث خطأ من جهتنا فلم أتمكن من قراءة رسالتك ولم يتغير شيء. أرسلها من جديد بعد لحظات.",
  ...inRow({
    "A problem on our side stopped your note for p{number}. Please send it again.":
      "منعت مشكلة من جهتنا وصول ملاحظتك على p{number}. أرسلها من جديد.",
    "p{number} is still being made, so your note goes to the team as soon as its draft is ready.":
      "ما زال p{number} قيد التنفيذ، وستصل ملاحظتك إلى الفريق فور جهوز مسودته.",
    "I sent p{number} back to the team with your note.": "أعدت p{number} إلى الفريق مع ملاحظتك.",
    "p{number} is already approved, so I left it as it is.":
      "تمت الموافقة على p{number} من قبل، فتركته كما هو.",
    "p{number} stopped on a problem, so it can't take a change until it is retried.":
      "توقف p{number} بسبب مشكلة، فلا يمكن تعديله حتى يُعاد تشغيله.",
    "p{number} has stopped on a problem and is waiting for a person, so I did not send your note. Retry it from its card in this thread, then send the note again.":
      "توقف p{number} بسبب مشكلة وينتظر قرار شخص، فلم أرسل ملاحظتك. أعد تشغيله من بطاقته في هذه المحادثة، ثم أرسل الملاحظة من جديد.",
    "I couldn't send p{number} back: the person who asked no longer has an account.":
      "لم أتمكن من إعادة p{number}: لم يعد لصاحب الطلب حساب.",
  }),
  "I couldn't send p{number} back: {reason}": "لم أتمكن من إعادة p{number}: {reason}",
  "That post no longer exists, so I did not send your note.":
    "لم يعد هذا المنشور موجودًا، فلم أرسل ملاحظتك.",
  "p{number} still isn't ready after two hours, so I did not send your note. Send it again when its draft is up.":
    "لم يجهز p{number} بعد ساعتين، فلم أرسل ملاحظتك. أرسلها من جديد عندما تظهر مسودته.",

  // orchestrator/quick-image.ts
  "Making it now.": "جارٍ التنفيذ الآن.",
  "Making the change now, as a new version.": "جارٍ تنفيذ التعديل الآن كنسخة جديدة.",
  "Here it is.": "تفضّل، هذه هي.",
  "Here is version {version}.": "هذه هي النسخة {version}.",

  // orchestrator/strategy.ts: the Strategist's note (the pillars' names and the learnings are its own words)
  ...forEachOf(
    [
      ["1 post", "لمنشور واحد"],
      ["{posts} posts", "للمنشورات ({posts})"],
    ],
    (posts, arabicPosts) => ({
      [`Strategy set for ${posts}: 1 pillar ({names}).`]: `جهزت الاستراتيجية ${arabicPosts}: محور واحد ({names}).`,
      [`Strategy set for ${posts}: {count} pillars ({names}).`]: `جهزت الاستراتيجية ${arabicPosts}، والمحاور {count} \u200f({names}).`,
      [`Strategy set for ${posts}: 1 pillar ({names}).\n{more}`]: `جهزت الاستراتيجية ${arabicPosts}: محور واحد ({names}).\n{more}`,
      [`Strategy set for ${posts}: {count} pillars ({names}).\n{more}`]: `جهزت الاستراتيجية ${arabicPosts}، والمحاور {count} \u200f({names}).\n{more}`,
    }),
  ),
  "Applied 1 new learning from the Analyst:\n{list}": "طُبِّق درس مستفاد جديد من المحلل:\n{list}",
  "Applied {count} new learnings from the Analyst:\n{list}":
    "طُبِّقت دروس مستفادة جديدة من المحلل (عددها {count}):\n{list}",
  "No new learnings bear on this brief yet.": "لا توجد دروس مستفادة جديدة تخص هذا البريف بعد.",
  "No new learnings bear on this brief yet.\n{more}":
    "لا توجد دروس مستفادة جديدة تخص هذا البريف بعد.\n{more}",
  "Still following: {learnings}.": "ما زلنا نتبع: {learnings}.",
  "Still following: {learnings}.\n{more}": "ما زلنا نتبع: {learnings}.\n{more}",
  "Video hooks land at {timings}.": "توقيت افتتاحيات الفيديو: {timings}.",
  "- {learning} (measured {lift}×) → {posts}": "- {learning} (الأثر المقاس {lift}×) ← {posts}",
  "- {learning} (measured {lift}×) → {posts}\n{more}":
    "- {learning} (الأثر المقاس {lift}×) ← {posts}\n{more}",

  // learning/analyst-report.ts: the Analyst's weekly note
  ...forEachOf(
    [
      ["1 post scored", "منشور واحد مقيَّم"],
      ["{posts} posts scored", "المنشورات المقيَّمة {posts}"],
    ],
    (posts, arabicPosts) => ({
      [`Weekly analysis, week of {date}: ${posts} ({variants} platform variants).\n{more}`]: `التحليل الأسبوعي، أسبوع {date}: ${arabicPosts} (نسخ المنصات: {variants}).\n{more}`,
      [`Weekly analysis, week of {date}: ${posts} ({variants} platform variants). Mean score {score} against the account baseline of {usual}.\n{more}`]: `التحليل الأسبوعي، أسبوع {date}: ${arabicPosts} (نسخ المنصات: {variants}). متوسط التقييم {score} مقابل المعدّل المعتاد {usual}.\n{more}`,
    }),
  ),
  "No pattern was strong enough to act on yet; the next campaign keeps testing.":
    "لم يظهر نمط قوي بما يكفي للبناء عليه بعد، وستواصل الحملة القادمة الاختبار.",
  "Learned:\n{list}": "الدروس المستفادة:\n{list}",
  ...forEachOf(
    [
      ["low", "منخفضة"],
      ["medium", "متوسطة"],
      ["high", "عالية"],
    ],
    (confidence, arabic) => ({
      [`- {learning} ({metric}; measured {lift}× over {posts} posts, ${confidence} confidence)\n{more}`]: `- {learning} ({metric}، الأثر المقاس {lift}× على {posts} منشورات، الثقة ${arabic})\n{more}`,
    }),
  ),
  "The Strategist applies it in the client's next campaign.":
    "سيطبّقه خبير الاستراتيجية في حملة العميل القادمة.",
  "The Strategist applies them in the client's next campaigns.":
    "سيطبّقها خبير الاستراتيجية في حملات العميل القادمة.",
  "It is for the team to weigh when planning: the Strategist only acts on hook timing, hook types and pillars.":
    "القرار فيه للفريق عند التخطيط: يتصرف خبير الاستراتيجية في توقيت الافتتاحيات وأنواعها ومحاور المحتوى فقط.",
  "They are for the team to weigh when planning: the Strategist only acts on hook timing, hook types and pillars.":
    "القرار فيها للفريق عند التخطيط: يتصرف خبير الاستراتيجية في توقيت الافتتاحيات وأنواعها ومحاور المحتوى فقط.",
  "The Strategist applies the hook and pillar finding in the client's next campaign; the rest are for the team to weigh when planning.":
    "سيطبّق خبير الاستراتيجية ما يخص الافتتاحيات والمحاور في حملة العميل القادمة، والباقي للفريق عند التخطيط.",
  "The Strategist applies the hook and pillar findings in the client's next campaign; the rest are for the team to weigh when planning.":
    "سيطبّق خبير الاستراتيجية ما يخص الافتتاحيات والمحاور في حملة العميل القادمة، والباقي للفريق عند التخطيط.",

  // services/onboarding-model.ts: the Manager's message after reading a new client's files
  ...forEachOf(
    [
      ["I read 1 file", "قرأت ملفًا واحدًا"],
      ["I read {files} files", "قرأت الملفات ({files})"],
      ["I read the website", "قرأت الموقع"],
      ["I read 1 file and the website", "قرأت ملفًا واحدًا والموقع"],
      ["I read {files} files and the website", "قرأت الملفات ({files}) والموقع"],
    ],
    (read, arabic) => ({
      [`${read} for {client} and proposed its profile; it waits on the Profile tab. {more}`]: `${arabic} للعميل {client} واقترحت ملفه التعريفي، وهو بانتظارك في تبويب الملف التعريفي. {more}`,
    }),
  ),
  "There is nothing on {client}'s shelf yet, so the profile is open. {more}":
    "لا توجد ملفات للعميل {client} بعد، لذلك ما زال ملفه التعريفي مفتوحًا. {more}",
  "Nothing is left to ask.": "لم يبقَ ما أسأل عنه.",
  "One thing the material does not say:\n{questions}": "أمر واحد لا تذكره الملفات:\n{questions}",
  "{count} things the material does not say:\n{questions}": {
    two: "أمران لا تذكرهما الملفات:\n{questions}",
    few: "{count} أمور لا تذكرها الملفات:\n{questions}",
    other: "{count} أمرًا لا تذكرها الملفات:\n{questions}",
  },
  "{questions}\nAnswer on the Profile tab and the profile fills itself.":
    "{questions}\nأجب في تبويب الملف التعريفي ليكتمل الملف من تلقاء نفسه.",
};

/** What happened in a campaign and what each agent made: services/campaign-record.ts, campaign-record.ts. */
const campaignRecord: Dictionary = {
  "{name} started the brief": "بدأ البريف من {name}",
  "The brief was confirmed": "تم تأكيد البريف",
  "The Manager proposed plan v{version}": "اقترح المدير الخطة، النسخة {version}",
  "{name} approved plan v{version}": "تمت الموافقة على الخطة، النسخة {version}، من {name}",
  "Plan v{version} started with no sign-off on record":
    "بدأ تنفيذ الخطة، النسخة {version}، دون موافقة مسجّلة",
  ...forEachOf(
    [
      [
        "Strategist",
        "working out the angles",
        "finished the strategy",
        "بدأ خبير الاستراتيجية تحديد الزوايا",
        "أنهى خبير الاستراتيجية العمل على الاستراتيجية",
        "لم يُكمل خبير الاستراتيجية تحديد الزوايا",
      ],
      [
        "Copywriter",
        "writing",
        "finished writing",
        "بدأ كاتب المحتوى الكتابة",
        "أنهى كاتب المحتوى الكتابة",
        "لم يُكمل كاتب المحتوى الكتابة",
      ],
      [
        "Visual Director",
        "the visuals for",
        "finished the visuals for",
        "بدأ المخرج البصري العمل على الصور والفيديو",
        "أنهى المخرج البصري الصور والفيديو",
        "لم يُكمل المخرج البصري الصور والفيديو",
      ],
      [
        "Adapter",
        "the platform versions of",
        "finished the platform versions of",
        "بدأ منسّق المنصات تجهيز نسخ المنصات",
        "أنهى منسّق المنصات نسخ المنصات",
        "لم يُكمل منسّق المنصات نسخ المنصات",
      ],
      [
        "Manager",
        "checking",
        "finished checking",
        "بدأ المدير المراجعة",
        "أنهى المدير المراجعة",
        "لم يُكمل المدير المراجعة",
      ],
    ],
    (agent, doing, done, started, finished, stuck) => ({
      [`${agent} started ${doing}`]: started,
      [`${agent} started ${doing} {post}`]: `${started}: {post}`,
      [`${agent} ${done}`]: finished,
      [`${agent} ${done} {post}`]: `${finished}: {post}`,
      [`${agent} couldn't finish ${doing}`]: stuck,
      [`${agent} couldn't finish ${doing} {post}`]: `${stuck}: {post}`,
    }),
  ),
  "It is waiting for a person to retry it or decide.": "بانتظار شخص يعيد تشغيلها أو يقرر.",
  "Render queued: image {label}": "صورة في انتظار التوليد: {label}",
  "Render queued: video shot {label}": "لقطة فيديو في انتظار التوليد: {label}",
  ...inRow({
    "A stand-in drawn by the test server, not a real render.":
      "صورة مؤقتة رسمها خادم التجربة، وليست توليدًا حقيقيًا.",
  }),
  "It failed.": "تعذّر توليدها.",
  "It was not kept.": "لم يُحتفظ بها.",
  "p{number} was sent for approval": "أُرسل p{number} للموافقة",
  "p{number} was sent for approval (round {round})": "أُرسل p{number} للموافقة (الجولة {round})",
  "{name} approved p{number}": "تمت الموافقة على p{number} من {name}",
  "{name} asked for changes to p{number}": "طُلبت تعديلات على p{number} من {name}",

  // packages/shared/src/campaign-record.ts: one line for what a step made, with its detail after a stop
  ...forEachOf([[""], [". {detail}"]], (detail) =>
    also(
      {
        "1 content pillar, 1 angle": "محور محتوى واحد وزاوية واحدة",
        "1 content pillar, {angles} angles": "محور محتوى واحد، وعدد الزوايا {angles}",
        "{pillars} content pillars, 1 angle": "عدد محاور المحتوى {pillars}، وزاوية واحدة",
        "{pillars} content pillars, {angles} angles":
          "عدد محاور المحتوى {pillars}، وعدد الزوايا {angles}",
        "Script: 1 scene, {seconds} seconds": {
          by: "seconds",
          few: "سيناريو: مشهد واحد، المدة {seconds} ثوانٍ",
          other: "سيناريو: مشهد واحد، المدة {seconds} ثانية",
        },
        "Script: {scenes} scenes, {seconds} seconds": {
          by: "seconds",
          few: "سيناريو: عدد المشاهد {scenes}، المدة {seconds} ثوانٍ",
          other: "سيناريو: عدد المشاهد {scenes}، المدة {seconds} ثانية",
        },
        "Carousel: 1 slide": "كاروسيل: شريحة واحدة",
        "Carousel: {count} slides": {
          two: "كاروسيل: شريحتان",
          few: "كاروسيل: {count} شرائح",
          other: "كاروسيل: {count} شريحة",
        },
        "1 video shot planned": "خُطّطت لقطة فيديو واحدة",
        "{count} video shots planned": {
          two: "خُطّطت لقطتا فيديو",
          few: "خُطّطت {count} لقطات فيديو",
          other: "خُطّطت {count} لقطة فيديو",
        },
        "1 image shot planned": "خُطّطت صورة واحدة",
        "{count} image shots planned": {
          two: "خُطّطت صورتان",
          few: "خُطّطت {count} صور",
          other: "خُطّطت {count} صورة",
        },
        "{videos} video shot and {images} image shot planned":
          "خُطّطت لقطات الفيديو ({videos}) والصور ({images})",
        "{videos} video shot and {images} image shots planned":
          "خُطّطت لقطات الفيديو ({videos}) والصور ({images})",
        "{videos} video shots and {images} image shot planned":
          "خُطّطت لقطات الفيديو ({videos}) والصور ({images})",
        "{videos} video shots and {images} image shots planned":
          "خُطّطت لقطات الفيديو ({videos}) والصور ({images})",
        "1 platform version": "نسخة منصة واحدة",
        "{count} platform versions": {
          two: "نسختان للمنصات",
          few: "{count} نسخ للمنصات",
          other: "{count} نسخة للمنصات",
        },
        "Checked: no issues found": "تمت المراجعة: لا توجد ملاحظات",
        "Checked: found 1 issue": "تمت المراجعة: ملاحظة واحدة",
        "Checked: found {count} issues": {
          two: "تمت المراجعة: ملاحظتان",
          few: "تمت المراجعة: {count} ملاحظات",
          other: "تمت المراجعة: {count} ملاحظة",
        },
      },
      (text) => `${text}${detail}`,
    ),
  ),
  Caption: "الكابشن",
  "Caption. {detail}": "الكابشن. {detail}",
  "Instagram · {others}": "إنستغرام · {others}",
  "Facebook · {others}": "فيسبوك · {others}",
  "TikTok · {others}": "تيك توك · {others}",
};

/** Health and Developer: services/health, config-report.ts. */
const health: Dictionary = {
  // services/health/health.ts: what an alert means
  "Nothing is broken: agent work waits for the daily token budget, which starts again at UTC midnight. To continue sooner, raise DAILY_TOKEN_CAP in the server's settings and restart it.":
    "لا يوجد عطل: عمل الوكلاء ينتظر حصة التوكن اليومية، وتبدأ من جديد عند منتصف الليل بتوقيت UTC. للمتابعة قبل ذلك ارفع قيمة DAILY_TOKEN_CAP في إعدادات الخادم وأعد تشغيله.",
  "The account's sign-in is the cause, not the work. Reconnect it from the client's Accounts tab.":
    "السبب هو ربط الحساب وليس العمل نفسه. أعد ربطه من تبويب حسابات العميل.",
  "The account cannot read this post's numbers. Reconnect it from the client's Accounts tab and grant what it asks for.":
    "لا يستطيع الحساب قراءة أرقام هذا المنشور. أعد ربطه من تبويب حسابات العميل وامنح الصلاحيات المطلوبة.",
  "The Manager could not finish this step. Sending your message again in the campaign's chat runs it again; the Manager's activity keeps what the model provider answered.":
    "لم يتمكن المدير من إكمال هذه الخطوة. إرسال رسالتك من جديد في محادثة الحملة يعيد تشغيلها، وسجل نشاط المدير يحفظ رد مزوّد النموذج.",
  "It is retried or cancelled from the calendar.": "أعد المحاولة أو ألغِه من التقويم.",
  "The week's analysis did not finish. Run it again from here.":
    "لم يكتمل تحليل الأسبوع. شغّله من جديد من هنا.",
  "Nothing to do yet: it was queued again automatically, and it is stopped for a person if it stalls a second time.":
    "لا حاجة إلى إجراء الآن: أُعيد تشغيلها تلقائيًا، وإن توقفت مرة ثانية فستنتظر قرار شخص.",
  ...forEachOf(
    [
      ["being written", "قيد الكتابة"],
      ["having its pictures made", "قيد تجهيز الصور"],
      ["being cut for its platforms", "قيد التجهيز للمنصات"],
      ["in the Manager's check", "قيد مراجعة المدير"],
      ["in production", "قيد الإنتاج"],
    ],
    (status, arabic) => ({
      [`{post} reads as ${status}, but no step is working on it, waiting or stopped.`]: `حالة {post} هي «${arabic}»، لكن لا توجد خطوة تعمل عليه أو تنتظر أو متوقفة.`,
    }),
  ),
  "Nothing will move this post by itself: every step planned for it has ended, yet it never reached approval. There is nothing to retry. This is a fault to report, with the campaign's task list as the evidence.":
    "لن يتحرك هذا المنشور من تلقاء نفسه: انتهت كل الخطوات المخطَّطة له دون أن يصل إلى الموافقة، ولا يوجد ما يمكن إعادة تشغيله. هذا خلل يجب الإبلاغ عنه، وقائمة مهام الحملة هي الدليل.",

  // services/health/health.ts, system-events.ts: the server's own faults
  ...forEachOf(
    [
      [
        "A start of the server",
        "starts of the server",
        "failed before the API came up",
        "تعذّر تشغيل الخادم مرة قبل أن يعمل",
        "تعذّر تشغيل الخادم قبل أن يعمل (عدد المرات: {count})",
        "تعذّر تشغيل الخادم قبل أن يعمل ({count} مرة على الأقل)",
      ],
      [
        "A job",
        "jobs",
        "failed for good in the last 24 hours",
        "تعذّرت عملية واحدة نهائيًا خلال آخر 24 ساعة",
        "عمليات تعذّرت نهائيًا خلال آخر 24 ساعة: {count}",
        "عمليات تعذّرت نهائيًا خلال آخر 24 ساعة: {count} على الأقل",
      ],
      [
        "A request",
        "requests",
        "ended in a server error in the last 24 hours",
        "انتهى طلب واحد بخطأ في الخادم خلال آخر 24 ساعة",
        "طلبات انتهت بخطأ في الخادم خلال آخر 24 ساعة: {count}",
        "طلبات انتهت بخطأ في الخادم خلال آخر 24 ساعة: {count} على الأقل",
      ],
    ],
    (one, many, what, arabicOne, arabicMany, arabicLeast) => ({
      [`${one} ${what}.`]: `${arabicOne}.`,
      [`{count} ${many} ${what}.`]: `${arabicMany}.`,
      [`At least {count} ${many} ${what}.`]: `${arabicLeast}.`,
    }),
  ),
  "The bundled ffmpeg failed its start-up check.": "لم يجتز ffmpeg المرفق الفحص عند بدء التشغيل.",
  "Newest: {message} Recent events and Queues, further down this page, list each one.":
    "الأحدث: {message} تجد كلًا منها في «آخر الأحداث» و«قوائم الانتظار» أسفل هذه الصفحة.",
  "A start at {time} stopped before the API came up.":
    "توقف التشغيل الذي بدأ في {time} قبل أن يعمل الخادم.",
  "A start at {time} stopped before the API came up: {step} failed. {detail}":
    "توقف التشغيل الذي بدأ في {time} قبل أن يعمل الخادم: تعذّرت الخطوة {step}. {detail}",
  "The bundled ffmpeg passed its start-up check.": "اجتاز ffmpeg المرفق الفحص عند بدء التشغيل.",
  "The bundled ffmpeg failed its start-up check, so videos stay first clips: {reason}":
    "لم يجتز ffmpeg المرفق الفحص عند بدء التشغيل، لذلك تبقى الفيديوهات على مقطعها الأول: {reason}",
  "no reason given": "لم يُذكر السبب",
  "The API started on build {build}.": "بدأ الخادم العمل على الإصدار {build}.",
  "The API started (not a packaged build).": "بدأ الخادم العمل (ليس إصدارًا مُعدًّا للنشر).",
  // jobs/runtime.ts, plugins/errors.ts, orchestrator/lost-replies.ts
  "{job} failed for good after 1 attempt ({error}).":
    "تعذّرت العملية {job} نهائيًا بعد محاولة واحدة ({error}).",
  "{job} failed for good after {count} attempts ({error}).": {
    two: "تعذّرت العملية {job} نهائيًا بعد محاولتين ({error}).",
    few: "تعذّرت العملية {job} نهائيًا بعد {count} محاولات ({error}).",
    other: "تعذّرت العملية {job} نهائيًا بعد {count} محاولة ({error}).",
  },
  "Redis no longer held 1 timed job ({names}); it was registered again.":
    "فقد Redis مهمة دورية واحدة ({names})، وتم تسجيلها من جديد.",
  "Redis no longer held {count} timed jobs ({names}); they were registered again.": {
    two: "فقد Redis مهمتين دوريتين ({names})، وتم تسجيلهما من جديد.",
    few: "فقد Redis {count} مهام دورية ({names})، وتم تسجيلها من جديد.",
    other: "فقد Redis {count} مهمة دورية ({names})، وتم تسجيلها من جديد.",
  },
  "{method} {route} answered {status} ({error}).": "ردّ {method} {route} برمز {status} ({error}).",
  ...forEachOf(
    [
      ["intake", "قراءة البريف"],
      ["plan", "كتابة الخطة"],
      ["steer", "الرد في المحادثة"],
    ],
    (action, arabic) => ({
      [`The Manager's ${action} for a campaign had no job left to run it, most likely lost to a restart. It was queued again.`]: `ضاعت خطوة «${arabic}» لدى المدير في إحدى الحملات، على الأرجح بسبب إعادة تشغيل الخادم. أُعيدت إلى قائمة الانتظار.`,
    }),
  ),

  // services/health/playbooks.ts: why a step stopped, and whether Retry can work
  "The model provider refused the server's key (HTTP {status}). Nothing passes until ANTHROPIC_API_KEY is corrected in the server's settings and the server is restarted.":
    "رفض مزوّد النموذج مفتاح الخادم (HTTP {status}). لن ينجح شيء حتى يُصحَّح ANTHROPIC_API_KEY في إعدادات الخادم ويُعاد تشغيله.",
  "The model provider does not know the model this server asks for (HTTP 404). Nothing passes until ANTHROPIC_MODEL names a model the key can use and the server is restarted.":
    "لا يعرف المزوّد النموذج الذي يطلبه هذا الخادم (HTTP 404). لن ينجح شيء حتى يُضبط ANTHROPIC_MODEL على نموذج متاح لهذا المفتاح ويُعاد تشغيل الخادم.",
  ...forEachOf(
    [
      ["", ""],
      [" (HTTP {status})", " (HTTP {status})"],
    ],
    (code, arabic) => ({
      [`The model provider rejected the request itself${code}, not for load. Retry sends the same request. The provider's own words are in the step's message: if they are about the account (its credit, its limits), that is what to fix; otherwise it needs a developer to look at what was sent.`]: `رفض مزوّد النموذج الطلب نفسه${arabic}، وليس بسبب الضغط. إعادة المحاولة ترسل الطلب ذاته. كلام المزوّد موجود في رسالة الخطوة: إن كان عن الحساب (رصيده أو حدوده) فهذا ما يجب حله، وإلا فالأمر بحاجة إلى مطوّر يراجع ما أُرسل.`,
    }),
  ),
  "The model provider failed or was overloaded when this ran, and it has answered other work since. Nothing is wrong with this step.":
    "كان مزوّد النموذج متعطلًا أو تحت ضغط عند تشغيل هذه الخطوة، وقد ردّ على أعمال أخرى بعدها. لا مشكلة في الخطوة نفسها.",
  "The model provider failed within the last few minutes and has not answered anything since. Nothing is wrong with this step. Wait a little, then Retry.":
    "تعطّل مزوّد النموذج خلال الدقائق الأخيرة ولم يردّ على شيء بعدها. لا مشكلة في الخطوة نفسها. انتظر قليلًا ثم أعد المحاولة.",
  "The model provider failed when this ran. Nothing has been asked of it since, so it is not known whether it is back. Nothing is wrong with this step, and Retry will tell.":
    "كان مزوّد النموذج متعطلًا عند تشغيل هذه الخطوة. لم يُطلب منه شيء بعدها، فلا نعرف إن كان قد عاد. لا مشكلة في الخطوة نفسها، وستوضح إعادة المحاولة ذلك.",
  ...forEachOf(
    [
      ["This step", "هذه الخطوة"],
      ["The motion design", "خطوة تصميم الحركة"],
      ["The review of the motion design", "خطوة مراجعة تصميم الحركة"],
      ["The review of the pictures", "خطوة مراجعة الصور"],
    ],
    (step, arabic) => ({
      [`${step} changed after it failed: a release changed its rules or instructions. This stop has not been tried on what the step runs on now, and Retry is how to find out.`]: `تغيّرت ${arabic} بعد تعذّرها: عدّل إصدار جديد قواعدها أو تعليماتها. لم تُجرَّب بعد على وضعها الحالي، وإعادة المحاولة هي الطريقة لمعرفة ذلك.`,
      [`${step} changed after it failed: its craft notes changed. This stop has not been tried on what the step runs on now, and Retry is how to find out.`]: `تغيّرت ${arabic} بعد تعذّرها: تغيّرت ملاحظات الوكيل المهنية. لم تُجرَّب بعد على وضعها الحالي، وإعادة المحاولة هي الطريقة لمعرفة ذلك.`,
      [`${step} has failed the same way {times} times over {rounds} rounds. Either what it is given cannot meet its rules, or two rules contradict each other. It needs a developer to look.`]: `تعذّرت ${arabic} بالطريقة نفسها {times} مرات على مدى {rounds} جولات. إما أن ما يصلها لا يمكن أن يستوفي قواعدها، أو أن قاعدتين تتعارضان. الأمر بحاجة إلى مطوّر.`,
      [`${step} has failed the same way {times} times over {rounds} rounds: {rule}. Either what it is given cannot meet its rules, or two rules contradict each other. It needs a developer to look.`]: `تعذّرت ${arabic} بالطريقة نفسها {times} مرات على مدى {rounds} جولات: {rule}. إما أن ما يصلها لا يمكن أن يستوفي قواعدها، أو أن قاعدتين تتعارضان. الأمر بحاجة إلى مطوّر.`,
    }),
  ),
  "The agent broke the same rule on all {count} attempts. Retry starts it afresh. If it stops the same way again, it will not pass without a change to what it is given.":
    "خالف الوكيل القاعدة نفسها في كل المحاولات ({count}). إعادة المحاولة تبدأ من جديد. إن توقفت الخطوة بالطريقة نفسها فلن تنجح دون تغيير ما يصلها.",
  "The agent broke the same rule on all {count} attempts: {rule}. Retry starts it afresh. If it stops the same way again, it will not pass without a change to what it is given.":
    "خالف الوكيل القاعدة نفسها في كل المحاولات ({count}): {rule}. إعادة المحاولة تبدأ من جديد. إن توقفت الخطوة بالطريقة نفسها فلن تنجح دون تغيير ما يصلها.",
  "The agent's answers kept breaking its rules, not the same one each time. Retry starts it afresh.":
    "استمرت إجابات الوكيل في مخالفة القواعد، وليست القاعدة نفسها في كل مرة. إعادة المحاولة تبدأ من جديد.",
  "The agent's answers kept breaking its rules, not the same one each time (last: {rule}). Retry starts it afresh.":
    "استمرت إجابات الوكيل في مخالفة القواعد، وليست القاعدة نفسها في كل مرة (آخرها: {rule}). إعادة المحاولة تبدأ من جديد.",
  "The app built a request that this step's own rules reject before the model is even called. Retry rebuilds the same request from the same records. This is a fault in the code and needs a release.":
    "أنشأ التطبيق طلبًا ترفضه قواعد الخطوة نفسها قبل الاتصال بالنموذج. إعادة المحاولة تنشئ الطلب ذاته من السجلات ذاتها. هذا خلل في البرمجة ويحتاج إلى إصدار جديد.",
  "The step stalled twice with no worker running it. That is what a restart in the middle of it looks like, and also what a queue that no worker is reading looks like. Nothing is wrong with the work itself. If Retry stalls too, the workers are the cause, and an Admin can see what is waiting under Developer, Health.":
    "توقفت الخطوة مرتين دون أن يشغّلها أحد. يحدث هذا عند إعادة تشغيل الخادم أثناءها، ويحدث أيضًا إن لم يكن هناك ما يعالج قائمة الانتظار. لا مشكلة في العمل نفسه. إن توقفت بعد إعادة المحاولة أيضًا فالسبب في معالجة قوائم الانتظار، ويمكن للمشرف رؤية ما ينتظر في «المطوّر» ثم «حالة النظام».",
  "The reviewer rejected every take of at least one shot. Keep the best takes to send the post on as it is, or Retry to have the shots made again.":
    "رُفضت في المراجعة كل محاولات لقطة واحدة على الأقل. احتفظ بأفضل المحاولات ليتابع المنشور كما هو، أو أعد المحاولة لتوليد اللقطات من جديد.",
  "The motion design was still weak after its revisions. Retry composes it again from the start.":
    "بقي تصميم الحركة ضعيفًا بعد التعديلات. إعادة المحاولة تنشئه من البداية.",
  "The result used words the client has banned. Retry writes it again. If it keeps happening, the brief or the client's banned words need a look.":
    "احتوى الناتج على كلمات يحظرها العميل. إعادة المحاولة تكتبه من جديد. إن تكرر ذلك فراجع البريف أو قائمة الكلمات المحظورة للعميل.",
  "Joining the video's scenes failed on this server. If it was a one-off (the server was busy or restarting), Retry passes. If it fails again, the video engine on this server is the cause, and an Admin can read why under Developer, Health.":
    "تعذّر دمج مشاهد الفيديو على هذا الخادم. إن كان ذلك عابرًا (كان الخادم مشغولًا أو يُعاد تشغيله) فستنجح إعادة المحاولة. وإن تكرر فالسبب محرّك الفيديو على الخادم، ويمكن للمشرف معرفة التفاصيل في «المطوّر» ثم «حالة النظام».",
  "Drawing one of the post's frames failed on this server. If it was a one-off, Retry passes. If it fails again it is a fault to report.":
    "تعذّر توليد أحد إطارات المنشور على هذا الخادم. إن كان ذلك عابرًا فستنجح إعادة المحاولة، وإن تكرر فهو خلل يجب الإبلاغ عنه.",
  "The post has no finished pictures to cut its platform versions from. Retry once its pictures are ready.":
    "لا توجد للمنشور صور مكتملة تُجهَّز منها نسخ المنصات. أعد المحاولة عندما تكتمل صوره.",
  "The step ended in an error, not on one of its rules; its message says what. If the cause was passing (an outage, a restart), Retry passes. If it stops the same way again, it will not pass without a change.":
    "انتهت الخطوة بخطأ وليس بمخالفة إحدى القواعد، ورسالتها توضّح السبب. إن كان السبب عابرًا (انقطاع أو إعادة تشغيل) فستنجح إعادة المحاولة. وإن توقفت بالطريقة نفسها فلن تنجح دون تغيير.",
  "Retry has every shot of this post made again, which uses the image provider again.":
    "إعادة المحاولة تولّد كل لقطات هذا المنشور من جديد، ويُحتسب ذلك لدى مزوّد الصور مرة أخرى.",
  "The model refused to answer this request. Retry sends the same request. What it was given (the brief, the script) has to change first.":
    "رفض النموذج الرد على هذا الطلب. إعادة المحاولة ترسل الطلب ذاته. يجب أولًا تغيير ما وصله (البريف أو السيناريو).",
  "The answer was cut off at the step's output limit. The same work produces an answer of the same length, so the limit for this step has to be raised in code.":
    "انقطعت الإجابة عند الحد الأقصى لهذه الخطوة. العمل نفسه ينتج إجابة بالطول نفسه، لذلك يجب رفع الحد في البرمجة.",

  // config-report.ts: the groups of settings, and what a stand-in means
  "Files and transcripts": "الملفات وتفريغ الكلام",
  "Data and workers": "البيانات والعمليات الخلفية",
  "Design workspace": "مساحة التصميم",
  "Reserved integrations": "تكاملات محجوزة",
  Server: "الخادم",
  "The agents are a stand-in: every answer is a canned test answer, and Claude isn't called. Set ANTHROPIC_API_KEY.":
    "الوكلاء في وضع التجربة: كل إجابة نص جاهز للاختبار، ولا يُستدعى Claude. اضبط ANTHROPIC_API_KEY.",
  "Pictures and clips are placeholders: no image provider is called.":
    "الصور والمقاطع مؤقتة: لا يُستدعى أي مزوّد صور.",
  "Transcripts are sample text, not what was said.": "نصوص التفريغ نماذج، وليست ما قيل فعلًا.",
  "Nothing is posted: each post is checked and simulated.":
    "لا يُنشر شيء: يُفحص كل منشور ويُحاكى نشره.",
  "No video engine: a video goes out as its first scene, its text only in previews. Set FFMPEG_PATH.":
    "لا يوجد محرّك فيديو: يُنشر الفيديو بمشهده الأول فقط، ويظهر نصه في المعاينة وحدها. اضبط FFMPEG_PATH.",
  "Not set: the provider renders no video, so every video is made of still pictures.":
    "غير مضبوط: لا يولّد المزوّد فيديو، فيُصنع كل فيديو من صور ثابتة.",
  "Not set: the agents run as a stand-in.": "غير مضبوط: يعمل الوكلاء في وضع التجربة.",
  "The agents are a stand-in on this server: no model key is set.":
    "الوكلاء في وضع التجربة على هذا الخادم: لم يُضبط مفتاح النموذج.",
  "Every agent answer is a canned test answer, so no real brief, copy, plan or review is being written. Set ANTHROPIC_API_KEY in the server's settings and restart it.":
    "كل إجابات الوكلاء نصوص جاهزة للاختبار، فلا يُكتب بريف أو نص أو خطة أو مراجعة حقيقية. اضبط ANTHROPIC_API_KEY في إعدادات الخادم وأعد تشغيله.",
  "Pictures are placeholders on this server: no image provider is set.":
    "الصور مؤقتة على هذا الخادم: لم يُضبط مزوّد للصور.",
  "Every picture and clip is a stand-in tile. Set VISUAL_PROVIDER to higgsfield with its key and HIGGSFIELD_IMAGE_MODEL in the server's settings, then restart it.":
    "كل صورة ومقطع مجرد بديل مؤقت. اضبط VISUAL_PROVIDER على higgsfield مع مفتاحه وHIGGSFIELD_IMAGE_MODEL في إعدادات الخادم، ثم أعد تشغيله.",
  "No video model is set, so every video is made of still pictures.":
    "لم يُضبط نموذج للفيديو، فيُصنع كل فيديو من صور ثابتة.",
  "Reels and TikToks are planned as video, but the image provider renders no clips without HIGGSFIELD_VIDEO_MODEL. Set it in the server's settings and restart; until then a video is its still pictures joined together.":
    "يُخطَّط الريل وتيك توك كفيديو، لكن مزوّد الصور لا يولّد مقاطع دون HIGGSFIELD_VIDEO_MODEL. اضبطه في إعدادات الخادم وأعد تشغيله. حتى ذلك الحين يُصنع الفيديو من صوره الثابتة مدمجةً.",
  "No video engine on this server: a video goes out as its first scene.":
    "لا يوجد محرّك فيديو على هذا الخادم: يُنشر الفيديو بمشهده الأول فقط.",
  "Nothing joins a video's scenes or burns in its text. The packaged build brings its own ffmpeg; if this shows on it, that ffmpeg failed its start-up check, and an Admin can read why under Recent events on this page. Otherwise set FFMPEG_PATH.":
    "لا يوجد ما يدمج مشاهد الفيديو أو يثبّت نصه عليه. الإصدار المُعدّ للنشر يأتي مع ffmpeg الخاص به، فإن ظهر هذا معه فإنه لم يجتز الفحص عند بدء التشغيل، ويمكن للمشرف معرفة السبب في «آخر الأحداث» في هذه الصفحة. في غير ذلك اضبط FFMPEG_PATH.",
  "Transcripts are sample text on this server, not what was said.":
    "نصوص التفريغ على هذا الخادم نماذج، وليست ما قيل فعلًا.",
  "Recordings and voice notes are not being transcribed. Set TRANSCRIPTION_PROVIDER to openai with TRANSCRIPTION_API_URL and TRANSCRIPTION_API_KEY, then restart.":
    "لا تُفرَّغ التسجيلات والملاحظات الصوتية. اضبط TRANSCRIPTION_PROVIDER على openai مع TRANSCRIPTION_API_URL وTRANSCRIPTION_API_KEY، ثم أعد التشغيل.",
  "Publishing is a dry run: nothing is posted.": "النشر تجريبي: لا يُنشر شيء فعليًا.",
  "Each post is checked and simulated, and its numbers are invented. When the accounts are connected and you want posts to go out, set PUBLISH_MODE to live with the platform's app keys.":
    "يُفحص كل منشور ويُحاكى نشره، وأرقامه غير حقيقية. بعد ربط الحسابات وعندما تريد النشر فعليًا، اضبط PUBLISH_MODE على live مع مفاتيح تطبيق المنصة.",
};

/** The rules below that open with a platform. */
const aboutAPlatform: Dictionary = {
  "{platform} isn't one of this post's targets; plan exactly one variant for each of: {platforms}.":
    "{platform} ليس من منصات هذا المنشور. المطلوب نسخة واحدة لكل من: {platforms}.",
  "{platform} already has a variant; plan exactly one variant per platform.":
    "توجد نسخة على {platform} من قبل. المطلوب نسخة واحدة لكل منصة.",
  "{platform} is listed twice.": "{platform} مكرر.",
  "{platform} is not enabled for {client} (enabled: {platforms}).":
    "{platform} غير مفعّل للعميل {client} (المفعّل: {platforms}).",
  "{platform} is not one of the brief's platforms ({platforms}).":
    "{platform} ليس من منصات البريف ({platforms}).",
  "{platform} is planned twice.": "{platform} مخطَّط مرتين.",
  "{platform} is not enabled for this client; use only: {platforms}.":
    "{platform} غير مفعّل لهذا العميل. المتاح: {platforms}.",
  "{platform} has no budget in the split, so a post cannot be boosted there.":
    "لا ميزانية في التوزيع على {platform}، فلا يمكن ترويج منشور عليه.",
  "{platform} has no budget in the split, so a test cannot run there.":
    "لا ميزانية في التوزيع على {platform}، فلا يمكن إجراء اختبار عليه.",
};

/**
 * The rules an agent's answer is checked against. They are written for the model, but a person meets
 * them too: in the Studio and the post editor, on a stopped step's card and in an agent's activity.
 */
const rules: Dictionary = listed({
  // About a platform (contracts/adapter.ts, contracts/media-buyer.ts, validators/intake.ts, task-graph.ts)
  ...perPlatform(aboutAPlatform),
  ...perPlatform(aboutAPlatform, PLATFORM_CODES),

  // Common to several
  'Uses the banned word "{word}". Rewrite without it.':
    "يحتوي على الكلمة المحظورة «{word}». أعد الصياغة من دونها.",
  'Uses the banned word "{word}" (as "{match}"). Rewrite without it.':
    "يحتوي على الكلمة المحظورة «{word}» (بصيغة «{match}»). أعد الصياغة من دونها.",
  'Expected a post ref like "p1"': "المطلوب رمز منشور مثل p1",
  'Expected a node id like "n1"': "المطلوب رمز خطوة مثل n1",
  'Expected a shot id like "s1"': "المطلوب رمز لقطة مثل s1",

  // packages/agents/src/validators/copy.ts
  "A {type} post needs a script (scenes, hook and timings).":
    "يحتاج هذا المنشور إلى سيناريو (المشاهد والافتتاحية والتوقيت).",
  "A {type} post has no {field}; set it to null.":
    "لا يحتوي هذا النوع من المنشورات على {field}، فاتركه فارغًا.",
  "A CAROUSEL post needs {least}–{most} slides.":
    "يحتاج الكاروسيل إلى ما بين {least} و{most} شرائح.",
  "A {type} post needs onScreenText: the words on the image.":
    "يحتاج هذا المنشور إلى النص الذي يظهر على الصورة.",
  'Scene {scene} lasts {length}s, too short for its on-screen text to be typed and read: "{text}" needs a scene of at least {least}s. Make the scene that long (keep the scenes contiguous and the total right), or merge it with a neighbouring scene.':
    "مدة المشهد {scene} هي {length} ث، وهي أقصر من أن يُكتب نصه ويُقرأ: يحتاج «{text}» إلى {least} ث على الأقل. أطِل المشهد (مع بقاء المشاهد متصلة والمجموع صحيحًا)، أو ادمجه مع مشهد مجاور.",
  'Scene {scene} lasts {length}s, too short for its on-screen text to be typed and read: "{text}" needs a scene of at least {least}s. Make the scene that long (keep the scenes contiguous and the total right), or cut its on-screen text to 1 character or fewer (spaces count).':
    "مدة المشهد {scene} هي {length} ث، وهي أقصر من أن يُكتب نصه ويُقرأ: يحتاج «{text}» إلى {least} ث على الأقل. أطِل المشهد (مع بقاء المشاهد متصلة والمجموع صحيحًا)، أو احذف نصه.",
  'Scene {scene} lasts {length}s, too short for its on-screen text to be typed and read: "{text}" needs a scene of at least {least}s. Make the scene that long (keep the scenes contiguous and the total right), or cut its on-screen text to {room} characters or fewer (spaces count).':
    "مدة المشهد {scene} هي {length} ث، وهي أقصر من أن يُكتب نصه ويُقرأ: يحتاج «{text}» إلى {least} ث على الأقل. أطِل المشهد (مع بقاء المشاهد متصلة والمجموع صحيحًا)، أو اختصر نصه بحيث لا يتجاوز عدد أحرفه {room} مع المسافات.",
  "The script runs {length}s; keep it to {most}s or less.":
    "مدة السيناريو {length} ث، والحد الأقصى {most}.",
  "Write the hook line the first scene lands.": "اكتب جملة الافتتاحية للمشهد الأول.",
  "The script has {count} scenes; use at most {most} (each scene gets its own shot), merging beats that share a visual.":
    "عدد مشاهد السيناريو {count}، والحد الأقصى {most} (لكل مشهد لقطته). ادمج المشاهد التي تشترك في الصورة.",
  "Scene indexes run 0, 1, 2…; this one should be {index}.":
    "ترقيم المشاهد يبدأ من 0 ويتتابع، ورقم هذا المشهد يجب أن يكون {index}.",
  "The first scene must start at 0s, not {start}s.":
    "يجب أن يبدأ المشهد الأول من الثانية 0، وليس من {start}.",
  "Scene {scene} starts at {start}s but scene {before} ends at {end}s; scenes must be contiguous (±{tolerance}s).":
    "يبدأ المشهد {scene} عند الثانية {start} بينما ينتهي المشهد {before} عند {end}. يجب أن تكون المشاهد متصلة (بفارق لا يتجاوز {tolerance} ث).",
  "Each scene needs voiceover or overlay text.": "يحتاج كل مشهد إلى تعليق صوتي أو نص على الشاشة.",
  "The scene durations add up to {sum}s but totalDurationSec is {total}s (±{tolerance}s).":
    "مجموع مدد المشاهد {sum} ث، بينما المدة الكلية المكتوبة {total} (الفارق المسموح {tolerance}).",
  "The hook lands at {time}s; it must land within the first {most}s.":
    "تأتي الافتتاحية عند الثانية {time}، ويجب أن تأتي خلال أول {most} ث.",
  "The hook ({time}s) must land inside the first scene ({start}s–{end}s).":
    "يجب أن تقع الافتتاحية (الثانية {time}) داخل المشهد الأول (من {start} إلى {end}).",
  "A carousel has {least}–{most} slides; this one has {count}.":
    "عدد شرائح الكاروسيل بين {least} و{most}، وعددها هنا {count}.",
  "Slide indexes run 0, 1, 2…; this one should be {index}.":
    "ترقيم الشرائح يبدأ من 0 ويتتابع، ورقم هذه الشريحة يجب أن يكون {index}.",
  "Every slide needs a headline.": "تحتاج كل شريحة إلى عنوان.",
  "The caption is empty.": "الكابشن فارغ.",
  "The caption is {length} characters; the limit is {most}.": {
    by: "length",
    few: "طول الكابشن {length} أحرف، والحد الأقصى {most}.",
    many: "طول الكابشن {length} حرفًا، والحد الأقصى {most}.",
    other: "طول الكابشن {length} حرف، والحد الأقصى {most}.",
  },
  "Write the call to action.": "اكتب الدعوة إلى التفاعل.",
  "Write alt text describing the visual.": "اكتب نصًا بديلًا يصف الصورة.",
  "This post isn't going to {platform}; write captions only for {platforms}.":
    "هذا المنشور غير مخصص للنشر على {platform}. اكتب الكابشن لهذه المنصات فقط: {platforms}.",
  "There is already a {platform} caption; write exactly one per platform.":
    "يوجد كابشن على {platform} من قبل. اكتب كابشن واحدًا لكل منصة.",
  "Add the {platform} caption: one per platform.": "أضف كابشن {platform}: لكل منصة كابشن واحد.",
  "There are {count} hashtags; use at most {most}.": "عدد الهاشتاغات {count}، والحد الأقصى {most}.",
  '"{tag}" is not a hashtag: write "#" followed by letters, digits or underscores, with no spaces.':
    "«{tag}» ليس هاشتاغ. اكتب # ثم حروفًا أو أرقامًا أو شرطات سفلية دون مسافات.",
  "{tag} is listed twice.": "{tag} مكرر.",
  "On {platform} the caption goes out with the hashtags appended after a blank line: {length} characters, and {same} takes {most}. Cut {extra} characters from the caption or the hashtags.":
    {
      by: "length",
      few: "على {platform} يُنشر الكابشن وبعده سطر فارغ ثم الهاشتاغات، ومجموعها {length} أحرف، والحد الأقصى {most}. اختصر {extra} حرفًا من الكابشن أو الهاشتاغات.",
      many: "على {platform} يُنشر الكابشن وبعده سطر فارغ ثم الهاشتاغات، ومجموعها {length} حرفًا، والحد الأقصى {most}. اختصر {extra} حرفًا من الكابشن أو الهاشتاغات.",
      other:
        "على {platform} يُنشر الكابشن وبعده سطر فارغ ثم الهاشتاغات، ومجموعها {length} حرف، والحد الأقصى {most}. اختصر {extra} حرفًا من الكابشن أو الهاشتاغات.",
    },
  "On {platform} the caption goes out with {count} hashtags (those written in the caption plus the appended ones), and {same} takes {most}. Drop {extra}.":
    "على {platform} سيظهر مع الكابشن {count} هاشتاغ (المكتوبة فيه والمضافة بعده)، والحد الأقصى {most}. العدد المطلوب حذفه: {extra}.",
  "Without video assembly the reel goes out as its first scene's clip alone, which runs {length}s; {platforms} videos of {least}s or more.":
    "دون دمج مشاهد الفيديو يُنشر الريل بمقطع مشهده الأول فقط، ومدته {length} ث، والحد الأدنى للفيديو {least} ث ({platforms}).",
  "Without video assembly the TikTok goes out as its first scene's clip alone, which runs {length}s; {platforms} videos of {least}s or more.":
    "دون دمج مشاهد الفيديو يُنشر فيديو تيك توك بمقطع مشهده الأول فقط، ومدته {length} ث، والحد الأدنى للفيديو {least} ث ({platforms}).",
  "Without video assembly the reel goes out as its first scene's take alone, rendered at {length}s; {platforms} videos of {least}s or more.":
    "دون دمج مشاهد الفيديو يُنشر الريل بلقطة مشهده الأول فقط، ومدتها {length} ث، والحد الأدنى للفيديو {least} ث ({platforms}).",
  "Without video assembly the TikTok goes out as its first scene's take alone, rendered at {length}s; {platforms} videos of {least}s or more.":
    "دون دمج مشاهد الفيديو يُنشر فيديو تيك توك بلقطة مشهده الأول فقط، ومدتها {length} ث، والحد الأدنى للفيديو {least} ث ({platforms}).",
  "Instagram takes": "إنستغرام",
  "Facebook takes": "فيسبوك",
  "TikTok takes": "تيك توك",
  "Instagram and Facebook take": "إنستغرام وفيسبوك",
  "Instagram and TikTok take": "إنستغرام وتيك توك",
  "Facebook and TikTok take": "فيسبوك وتيك توك",
  "The hook lands at {time}s; the strategy calls for it {wanted}, since the client's posts did better with later hooks. Land it {same}.":
    "تأتي الافتتاحية عند الثانية {time}، والاستراتيجية تطلبها {wanted}، لأن منشورات العميل نجحت أكثر بافتتاحيات متأخرة. اجعلها {same}.",
  "The hook lands at {time}s; the strategy calls for it by {target}s. Land it {wanted}.":
    "تأتي الافتتاحية عند الثانية {time}، والاستراتيجية تطلبها قبل الثانية {target}. اجعلها {wanted}.",
  "This is the previous copy unchanged; apply the reviewer's feedback.":
    "هذا هو النص السابق دون تغيير. طبّق ملاحظات المراجعة.",

  // packages/shared/src/contracts/adapter.ts
  'A {type} post\'s {platform} variant is {format}; use "{same}".':
    "مقاس نسخة {platform} لهذا المنشور هو {format}. استخدم «{same}».",
  ...forEachOf(
    [
      ["one per scene", "إطار لكل مشهد"],
      ["one per slide", "إطار لكل شريحة"],
      ["the single image", "الصورة الواحدة"],
    ],
    (unit, arabic) => ({
      [`The {platform} variant needs exactly 1 frame (${unit}), not {count}.`]: `تحتاج نسخة {platform} إلى إطار واحد (${arabic})، والموجود {count}.`,
      [`The {platform} variant needs exactly {wanted} frames (${unit}), not {count}.`]: `عدد إطارات نسخة {platform} يجب أن يكون {wanted} \u200f(${arabic})، والموجود {count}.`,
      [`Add the {platform} variant: {format}, 1 frame (${unit}).`]: `أضف نسخة {platform}: \u200f{format}، إطار واحد (${arabic}).`,
      [`Add the {platform} variant: {format}, {wanted} frames (${unit}).`]: `أضف نسخة {platform}: \u200f{format}، وعدد الإطارات {wanted} \u200f(${arabic}).`,
    }),
  ),
  "List the frames in reading order with positions 0 to {last}; this frame is number {index}.":
    "رتّب الإطارات حسب القراءة بأرقام من 0 إلى {last}. رقم هذا الإطار {index}.",
  '"{id}" isn\'t one of the masters; copy the assetId of the master this frame is cut from.':
    "«{id}» ليس من الصور الأصلية. استخدم معرّف الصورة الأصلية التي أُخذ منها هذا الإطار.",
  "A {type} frame is a still image and can't be cut from the {kind} master {id}; use an IMAGE master.":
    "الإطار هنا صورة ثابتة ولا يُؤخذ من الأصل {id} \u200f({kind}). استخدم صورة أصلية.",
  "Frame {position} shows scene {scene}, whose master is {id}; cut it from that master.":
    "يعرض الإطار {position} المشهد {scene}، وأصله {id}. خذه من هذا الأصل.",
  "Frame {position} shows slide {slide}, whose master is {id}; cut it from that master.":
    "يعرض الإطار {position} الشريحة {slide}، وأصلها {id}. خذه من هذا الأصل.",
  "An overlay needs words; set overlay to null for a clean frame.":
    "النص على الإطار فارغ. اكتب نصًا، أو اجعل الإطار بلا نص.",
  "The overlay runs {length} characters; keep it to {most}.": {
    by: "length",
    few: "طول النص على الإطار {length} أحرف، والحد الأقصى {most}.",
    many: "طول النص على الإطار {length} حرفًا، والحد الأقصى {most}.",
    other: "طول النص على الإطار {length} حرف، والحد الأقصى {most}.",
  },

  // packages/shared/src/design-rules.ts (validateCompositionSpec)
  "The script has no scene at position {position}; design exactly one entry per script scene, in script order.":
    "لا يوجد مشهد في السيناريو بالترتيب {position}. المطلوب تصميم واحد لكل مشهد حسب ترتيب السيناريو.",
  "Position {position} is script scene {scene}; set sceneIndex to {same}.":
    "الترتيب {position} هو المشهد {scene} في السيناريو. اضبط رقم المشهد على {same}.",
  "The script has 1 scene ({indexes}); design exactly one entry per scene, in script order.":
    "في السيناريو مشهد واحد ({indexes}). المطلوب تصميم واحد لكل مشهد حسب ترتيب السيناريو.",
  "The script has {count} scenes ({indexes}); design exactly one entry per scene, in script order.":
    "عدد مشاهد السيناريو {count} \u200f({indexes}). المطلوب تصميم واحد لكل مشهد حسب ترتيب السيناريو.",
  "The card ends ({end}s) before it starts ({start}s); endSec must be later than startSec.":
    "تنتهي البطاقة (الثانية {end}) قبل أن تبدأ (الثانية {start}). يجب أن تكون النهاية بعد البداية.",
  "The card starts at {start}s while the card before it runs to {end}s; cards of a scene follow each other in time and never overlap.":
    "تبدأ البطاقة عند الثانية {start} بينما تستمر السابقة حتى {end}. بطاقات المشهد تتتابع ولا تتداخل.",
  "The card starts {start}s after the scene cuts in; no caption may change on the frame of a cut, so start it at least {least}s in.":
    "تبدأ البطاقة بعد {start} ث من بداية المشهد. لا يتغير النص لحظة القطع، فابدأها بعد {least} ث على الأقل.",
  "The card runs to {end}s but scene {scene} lasts {length}s; end it at least {margin}s before the scene ends (by {latest}s), clear of the next cut.":
    "تستمر البطاقة حتى الثانية {end} ومدة المشهد {scene} هي {length} ث. أنهِها قبل نهاية المشهد بفارق {margin} ث على الأقل (عند الثانية {latest} كحد أقصى)، بعيدًا عن القطع التالي.",
  "The card stays {length}s; with its letters typed a frame each it needs at least {least}s to type and be read. Keep it longer or give it fewer words.":
    "تبقى البطاقة {length} ث، وتحتاج إلى {least} ث على الأقل لتُكتب حرفًا حرفًا وتُقرأ. أطِل مدتها أو قلّل كلماتها.",
  "Scene {scene} lasts {length}s, too short for a card of its words: clear of its cuts there is {room}s, and a card stays at least {least}s plus a frame per letter. Give this scene no cards (an empty list).":
    "مدة المشهد {scene} هي {length} ث، وهي أقصر من أن تتسع لبطاقة بكلماته: المتاح بعيدًا عن القطع {room} ث، وتحتاج البطاقة إلى {least} ث على الأقل ووقت إضافي لكل حرف. اترك هذا المشهد بلا بطاقات.",
  "A caption line needs words.": "سطر البطاقة فارغ. اكتب نصًا.",
  "The line has {count} words; a caption line carries at most {most}. Split the idea over two cards.":
    "عدد كلمات السطر {count}، والحد الأقصى {most}. وزّع الفكرة على بطاقتين.",
  "The card carries {count} words; one idea per card means at most {most}. Split it over two cards.":
    "عدد كلمات البطاقة {count}، ولكل بطاقة فكرة واحدة بحد أقصى {most} كلمات. وزّعها على بطاقتين.",
  "\"{text}\" is not a run of the copy's words; a caption line is taken word for word from the scene's voiceover or overlay text (or the cta or the hook), never written anew.":
    "«{text}» ليس من نص المنشور كما هو. يُؤخذ سطر البطاقة حرفيًا من التعليق الصوتي للمشهد أو النص على الشاشة (أو الدعوة إلى التفاعل أو الافتتاحية)، ولا يُكتب من جديد.",
  "The line has 1 word (indexes 0 to 0); wordIndex {index} names none of them.":
    "في السطر كلمة واحدة (رقمها 0)، ولا توجد كلمة برقم {index}.",
  "The line has {count} words (indexes 0 to {last}); wordIndex {index} names none of them.":
    "عدد كلمات السطر {count} \u200f(أرقامها من 0 إلى {last})، ولا توجد كلمة برقم {index}.",
  'A kashida only grows inside an Arabic word of three letters or more; "{word}" can\'t stretch. Use "key" or "pop" on it.':
    "لا تُمدّ بالكشيدة إلا كلمة عربية من ثلاثة أحرف أو أكثر، و«{word}» لا تقبل ذلك. اختر لها تأثيرًا آخر: key أو pop.",
  '"{word}" has {count} letters; kashidaSplit must be smaller (0 lets the engine split it in the middle).':
    "عدد أحرف «{word}» هو {count}، وموضع الكشيدة يجب أن يكون أصغر (القيمة 0 تضعها في الوسط).",
  'Kind "icon" needs an icon: one of clock, phone, heart, eye or coin.':
    "يحتاج تأثير الأيقونة إلى أيقونة: ساعة أو هاتف أو قلب أو عين أو عملة.",
  'Only kind "icon" carries an icon; set icon to "none" for a {kind} word.':
    "لا تظهر الأيقونة إلا مع تأثير الأيقونة. أزلها من هذه الكلمة ({kind}).",
  "Scene {scene} has words (its voiceover or overlay) but no card; most feeds are muted, so set its idea on screen in at least one card.":
    "في المشهد {scene} كلام (تعليق صوتي أو نص) دون بطاقة. معظم الناس يشاهدون دون صوت، فأظهر فكرته في بطاقة واحدة على الأقل.",
  'A scene without a cutaway has kind "none", an empty title and no items.':
    "المشهد الخالي من لقطة البيانات يكون دون عنوان ودون عناصر.",
  'A {kind} cutaway shows 1 to {most} items; add them, or set kind to "none".':
    "تعرض لقطة البيانات ({kind}) من عنصر واحد إلى {most} عناصر. أضفها، أو أزل اللقطة.",
  '"{text}" is not in the copy; a cutaway shows only numbers and words the scene\'s copy carries.':
    "«{text}» غير موجود في النص. لا تعرض لقطة البيانات إلا أرقامًا وكلمات من نص المشهد.",
  "Every cutaway item needs a label.": "يحتاج كل عنصر في لقطة البيانات إلى تسمية.",
  '"{text}" is not in the copy; a cutaway shows only words the scene\'s copy carries.':
    "«{text}» غير موجود في النص. لا تعرض لقطة البيانات إلا كلمات من نص المشهد.",
  '"{text}" is not in the copy; a cutaway shows only numbers the scene\'s copy carries, written as the copy writes them.':
    "«{text}» غير موجود في النص. لا تعرض لقطة البيانات إلا أرقامًا من نص المشهد، مكتوبة كما هي فيه.",
  "The end card needs its headline: the copy's call to action.":
    "تحتاج البطاقة الختامية إلى عنوانها، وهو الدعوة إلى التفاعل في النص.",
  '"{text}" is not in the copy; the end card carries a handle, URL or number only when the copy already does. Otherwise set contact to "".':
    "«{text}» غير موجود في النص. لا تعرض البطاقة الختامية حسابًا أو رابطًا أو رقمًا إلا إن كان في النص. في غير ذلك اترك خانة التواصل فارغة.",
  'The first scene has nothing before it to cut from; use "cut".':
    "لا يوجد ما يسبق المشهد الأول لينتقل منه. استخدم القطع المباشر.",
  "The reel has no caption card at all; set each scene's idea on screen.":
    "لا توجد في الريل أي بطاقة نص. أظهر فكرة كل مشهد على الشاشة.",

  // packages/agents/src/validators/designer.ts, qa.ts
  "This is the previous design unchanged; apply the feedback to the cards, cuts, music or end card.":
    "هذا هو التصميم السابق دون تغيير. طبّق الملاحظات على البطاقات أو القطع أو الموسيقى أو البطاقة الختامية.",
  "A revise verdict needs notes: what the Designer should change, concrete enough to act on.":
    "طلب التعديل يحتاج إلى ملاحظات واضحة عمّا يجب تغييره في التصميم.",
  "Say what is wrong with the design: a revise verdict needs at least one issue.":
    "اذكر مشكلة واحدة على الأقل في التصميم عند طلب التعديل.",
  "An accept verdict asks for no change; set notes to null.":
    "القبول لا يطلب أي تعديل، فاترك الملاحظات فارغة.",
  "A revise verdict needs at least one issue saying what to change.":
    "طلب التعديل يحتاج إلى ملاحظة واحدة على الأقل عمّا يجب تغييره.",
  "A pass verdict has no issues; either leave issues empty or return revise.":
    "النجاح في المراجعة يعني عدم وجود ملاحظات. اترك الملاحظات فارغة أو اطلب تعديلًا.",
  "Automated checks failed ({names}); return revise with an issue for each.":
    "لم ينجح الفحص التلقائي ({names}). المطلوب طلب تعديل مع ملاحظة لكل منها.",
  "Write one or two sentences for the human reviewer.": "اكتب جملة أو جملتين لمن سيراجع المنشور.",
  '"{field}" is not a copy field; use one of {fields} (optionally with a sub-path).':
    "«{field}» ليس من حقول النص. استخدم أحد الحقول: {fields}.",
  "There are no visuals to review for this post; route copy problems to COPYWRITER.":
    "لا توجد صور لمراجعتها في هذا المنشور. وجّه ملاحظات النص إلى كاتب المحتوى.",
  "There are no platform variants to review for this post; route copy problems to COPYWRITER.":
    "لا توجد نسخ منصات لمراجعتها في هذا المنشور. وجّه ملاحظات النص إلى كاتب المحتوى.",
  "Say exactly what the specialist should change.": "حدّد بدقة ما يجب على الوكيل تغييره.",

  // packages/agents/src/validators/visual-director.ts
  ...forEachOf(
    [
      ["Scene {position}", "scene {position}", "المشهد {position}"],
      ["Slide {position}", "slide {position}", "الشريحة {position}"],
      ["The post's single image", "the post's single image", "صورة المنشور الوحيدة"],
    ],
    (opening, inside, arabic) => ({
      [`${opening} has no shot.`]: `لا توجد لقطة: ${arabic}.`,
      [`${opening} has {count} shots ({shots}).`]: `هناك أكثر من لقطة (عددها {count}): ${arabic} \u200f({shots}).`,
      [`s{number} is for ${inside}, which the copy no longer has.`]: `اللقطة s{number} مخصصة لجزء لم يعد في النص: ${arabic}.`,
      [`This shot is for ${inside}, which isn't one to plan here; plan exactly one shot for each of: {list} (sceneIndex and slideIndex set accordingly, the other null).`]: `هذه اللقطة لجزء غير مطلوب هنا: ${arabic}. المطلوب لقطة واحدة لكل من: {list}.`,
      [`${inside} already has a shot ({shot}); plan exactly one shot per {unit}.`]: `توجد لقطة من قبل ({shot}): ${arabic}. المطلوب لقطة واحدة فقط.`,
    }),
  ),
  "The visual provider renders no video; make this an IMAGE shot.":
    "لا يولّد مزوّد الصور فيديو. اجعل هذه اللقطة صورة.",
  "A {type} post is a still image; make this an IMAGE shot.":
    "هذا المنشور صورة ثابتة. اجعل هذه اللقطة صورة.",
  "A VIDEO shot needs durationSec: the clip length in seconds.":
    "تحتاج لقطة الفيديو إلى مدة بالثواني.",
  "The clip runs {length}s; the provider renders at most {most}s per clip.":
    "مدة المقطع {length} ث، وأقصى ما يولّده المزوّد {most} ث للمقطع.",
  "The visual provider renders no still images; make this a VIDEO shot.":
    "لا يولّد المزوّد صورًا ثابتة. اجعل هذه اللقطة فيديو.",
  "An IMAGE shot has no duration; set durationSec to null.": "لا مدة للصورة، فاترك المدة فارغة.",
  "These are the previous prompts unchanged; apply the feedback.":
    "هذه هي الأوصاف السابقة دون تغيير. طبّق الملاحظات.",
  "s{number} is already the id of shots[{index}]; give every shot its own id.":
    "الرمز s{number} مستخدم للقطة أخرى. لكل لقطة رمزها الخاص.",
  'Every master shot of a {type} post is rendered {aspect}; use "{same}".':
    "تُولَّد كل لقطات هذا المنشور بنسبة {aspect}. استخدم «{same}».",
  "Write the provider prompt: subject, setting, composition, light and style.":
    "اكتب وصف الصورة للمزوّد: الموضوع والمكان والتكوين والإضاءة والأسلوب.",
  "The client has no photos on file; leave referenceIds empty.":
    "لا توجد صور للعميل لدينا، فاترك الصور المرجعية فارغة.",
  "{id} isn't one of the client's photos listed in the request; use only those ids.":
    "{id} ليس من صور العميل المذكورة في الطلب. استخدم المذكور فقط.",
  "Add a shot for {missing}: every one of {list} needs exactly one.":
    "تنقص لقطة ({missing}): المطلوب لقطة واحدة لكل من {list}.",
  "A regenerate verdict needs revisedPrompt: the complete prompt for the next take.":
    "إعادة التوليد تحتاج إلى وصف كامل جديد للمحاولة التالية.",
  "revisedPrompt is this take's prompt unchanged; rewrite it to fix what the issues describe.":
    "الوصف الجديد هو وصف هذه المحاولة دون تغيير. أعد كتابته لحل المشكلات المذكورة.",
  "Say what is wrong with the take: a regenerate verdict needs at least one issue.":
    "اذكر مشكلة واحدة على الأقل في المحاولة عند طلب إعادة التوليد.",
  "An accept verdict has no next take; set revisedPrompt to null.":
    "القبول لا تتبعه محاولة أخرى، فاترك الوصف الجديد فارغًا.",

  // packages/agents/src/validators/intake.ts, plan.ts, publisher.ts; contracts/steer.ts
  "The one clarifying question has already been asked. Return the brief now and record every remaining gap as an assumption.":
    "طُرح السؤال التوضيحي الوحيد من قبل. المطلوب البريف الآن مع تسجيل كل نقص كافتراض.",
  "A second clarifying question is not allowed.": "لا يُسمح بسؤال توضيحي ثانٍ.",
  "Ask ONE consolidated question (this has {count} question marks): fold every gap into a single sentence.":
    "المطلوب سؤال واحد يجمع كل النواقص في جملة واحدة (عدد علامات الاستفهام هنا {count}).",
  '"{gap}" is listed twice.': "«{gap}» مكرر.",
  '"{id}" is not a client id from the roster.': "«{id}» ليس من العملاء المسجلين.",
  '"{id}" is not a client id from the roster: {list}.': "«{id}» ليس من العملاء المسجلين: {list}.",
  "The post mix adds up to {sum} but postCount is {count}; make them match.":
    "مجموع أنواع المنشورات {sum} بينما عددها المطلوب {count}. يجب أن يتطابقا.",
  "The window starts {date}, before today ({today}); it must start today or later.":
    "تبدأ المدة في {date}، قبل اليوم ({today}). يجب أن تبدأ اليوم أو بعده.",
  "The window ends {end}, before it starts ({start}).":
    "تنتهي المدة في {end}، قبل بدايتها ({start}).",
  "This campaign was started for client {id}; the brief must use that id.":
    "بدأت هذه الحملة للعميل {id}، ويجب أن يكون البريف له.",
  "{date} is in the past (today is {today}).": "{date} تاريخ مضى (اليوم {today}).",
  'There is no variant "{id}" in the request.': "لا توجد نسخة «{id}» في الطلب.",
  "Variant {id} is assigned twice; give each variant exactly one slot.":
    "للنسخة {id} موعدان. لكل نسخة موعد واحد.",
  "\"{time}\" isn't one of variant {id}'s candidates; copy one of their slotStart values exactly.":
    "«{time}» ليس من المواعيد المتاحة للنسخة {id}. اختر أحدها كما هو.",
  "Variant {id} has no slot; add an assignment for it.":
    "لا يوجد موعد للنسخة {id}. أضف لها موعدًا.",
  "Answer the person, or name the changes.": "أجب صاحب الرسالة، أو حدّد التعديلات.",
  "Keep the reply under {most} characters.": {
    by: "most",
    few: "الحد الأقصى للرد {most} أحرف.",
    many: "الحد الأقصى للرد {most} حرفًا.",
    other: "الحد الأقصى للرد {most} حرف.",
  },
  "There is no post {post}.": "لا يوجد منشور {post}.",
  "One change per post: join them.": "تعديل واحد لكل منشور: اجمع التعديلات معًا.",
  "Say what to change.": "اكتب ما الذي يجب تعديله.",
  "That change is too long.": "نص التعديل طويل جدًا.",

  // packages/shared/src/task-graph.ts
  "The plan has {count} posts; the brief asks for exactly {wanted}.":
    "عدد منشورات الخطة {count}، والبريف يطلب {wanted} بالضبط.",
  "The plan has {count} {type} posts; the brief's post mix asks for {wanted}.":
    "عدد منشورات {type} في الخطة {count}، والبريف يطلب {wanted}.",
  'Post ref "{post}" is used twice.': "رمز المنشور «{post}» مكرر.",
  "{date} is outside the campaign window {start} to {end}.":
    "{date} خارج مدة الحملة (من {start} إلى {end}).",
  "The graph has {count} nodes; {posts} posts allow at most {most}.":
    "عدد خطوات الخطة {count}، والحد الأقصى لعدد {posts} من المنشورات هو {most}.",
  'Node id "{id}" is used twice.': "رمز الخطوة «{id}» مكرر.",
  'Action "{action}" is performed by {agent}, not {other}.':
    "الخطوة «{action}» ينفّذها {agent} وليس {other}.",
  '"{action}" is not an enabled action (enabled: {actions}).':
    "الخطوة «{action}» غير مفعّلة (المفعّل: {actions}).",
  "The strategy node covers the whole campaign; its postRef must be null.":
    "خطوة الاستراتيجية للحملة كلها، ولا ترتبط بمنشور.",
  'A "{action}" node must name the post it works on.':
    "يجب أن تحدد الخطوة «{action}» المنشور الذي تعمل عليه.",
  'Unknown post "{post}".': "منشور غير معروف: «{post}».",
  "A node cannot depend on itself.": "لا يمكن أن تعتمد الخطوة على نفسها.",
  'Unknown node "{id}".': "خطوة غير معروفة: «{id}».",
  "Only one strategy node is allowed.": "يُسمح بخطوة استراتيجية واحدة فقط.",
  "Strategy is enabled: add one strategy node (postRef null) that every first per-post node depends on.":
    "الاستراتيجية مفعّلة: أضف خطوة استراتيجية واحدة تعتمد عليها أول خطوة في كل منشور.",
  'Post {post} has no "{action}" node.': "تنقص المنشور {post} الخطوة «{action}».",
  'Post {post} has {count} "{action}" nodes ({ids}); it needs exactly one.':
    "للمنشور {post} أكثر من خطوة «{action}» (عددها {count}: {ids})، والمطلوب واحدة.",
  'The "{action}" node for {post} must depend on exactly [{id}] (the strategy node).':
    "يجب أن تعتمد الخطوة «{action}» للمنشور {post} على خطوة الاستراتيجية [{id}] فقط.",
  'The "{action}" node for {post} must depend on exactly [{id}] (the "{before}" node for {same}).':
    "يجب أن تعتمد الخطوة «{action}» للمنشور {post} على الخطوة «{before}» \u200f[{id}] فقط.",
  "The dependencies form a cycle (involving {ids}).":
    "تعتمد بعض الخطوات على بعضها في حلقة ({ids}).",
  "Task graph has a cycle or an unknown dependency": "في الخطة حلقة أو خطوة غير معروفة",

  // packages/shared/src/contracts/strategist.ts
  "A pillar needs a name.": "يحتاج المحور إلى اسم.",
  'There is already a pillar called "{name}"; give each pillar its own name.':
    "يوجد محور باسم «{name}» من قبل. لكل محور اسمه الخاص.",
  'There is no post "{post}" in the plan; use the refs you were given.':
    "لا يوجد منشور «{post}» في الخطة.",
  "Post {post} already has an angle; give each post exactly one.":
    "للمنشور {post} زاوية من قبل. لكل منشور زاوية واحدة.",
  '"{pillar}" isn\'t one of your pillars; use one of: {pillars}.':
    "«{pillar}» ليس من المحاور. استخدم أحدها: {pillars}.",
  "Post {post} is a {type} with no video to time; set targetHookSec to null.":
    "لا يوجد فيديو في المنشور {post}، فاترك توقيت الافتتاحية فارغًا.",
  "A hook can be timed from {least}s to {most}s; {time}s is outside that.":
    "توقيت الافتتاحية بين الثانية {least} والثانية {most}، و{time} خارج ذلك.",
  'There is no learning "{id}" in the input; cite only the ids you were given.':
    "لا يوجد درس مستفاد برمز «{id}» في الطلب.",
  "Learning {id} is cited twice on this angle.": "الدرس المستفاد {id} مذكور مرتين في هذه الزاوية.",
  "Learning {id} applies to {types} on {platforms}, not to post {post} ({type}); don't cite it here.":
    "الدرس المستفاد {id} يخص {types} على {platforms}، وليس المنشور {post} \u200f({type}).",
  "Post {post} has no angle; add one for it.": "لا توجد زاوية للمنشور {post}. أضف واحدة.",
  "Learning {id} is listed twice.": "الدرس المستفاد {id} مكرر.",
  "Learning {id} was applied in an earlier campaign; it is context now, so leave it out of appliedLearningIds.":
    "طُبِّق الدرس المستفاد {id} في حملة سابقة، فلا يُسجَّل ضمن الدروس المطبَّقة الآن.",
  'There is no unapplied learning "{id}" in the input; list only ids you were given.':
    "لا يوجد في الطلب درس مستفاد غير مطبَّق برمز «{id}».",
  "No angle acts on learning {id}; cite it in the learningIds of the angles that use it, or leave it out.":
    "لا توجد زاوية تطبّق الدرس المستفاد {id}. اذكره في الزوايا التي تستخدمه، أو اتركه.",
  "Angles act on learning {id}; add it to appliedLearningIds.":
    "هناك زوايا تطبّق الدرس المستفاد {id}. أضفه إلى الدروس المطبَّقة.",
  "Learning {id} gives no hook timing to act on; don't cite it.":
    "لا يحدد الدرس المستفاد {id} توقيتًا للافتتاحية، فلا يُذكر هنا.",
  "Learning {id} names no hook type to act on; don't cite it.":
    "لا يحدد الدرس المستفاد {id} نوعًا للافتتاحية، فلا يُذكر هنا.",
  "Learning {id} names no pillar to act on; don't cite it.":
    "لا يحدد الدرس المستفاد {id} محورًا، فلا يُذكر هنا.",
  "This angle acts on learning {id}, which puts the hook {wanted}; set targetHookSec to match (it is {time}).":
    "تطبّق هذه الزاوية الدرس المستفاد {id}، وهو يضع الافتتاحية {wanted}. اضبط التوقيت عليه (قيمته الآن {time}).",
  'This angle acts on learning {id}, which favours {type} hooks; set hookType to "{wanted}" (it is "{current}").':
    "تطبّق هذه الزاوية الدرس المستفاد {id}، وهو يفضّل افتتاحيات من نوع {type}. اضبط النوع على «{wanted}» (قيمته الآن «{current}»).",
  'This angle acts on learning {id}, which favours the "{pillar}" pillar; put the post on a pillar named "{same}" (it is on "{current}").':
    "تطبّق هذه الزاوية الدرس المستفاد {id}، وهو يفضّل المحور «{pillar}». ضع المنشور على محور بهذا الاسم (هو الآن على «{current}»).",

  // packages/shared/src/contracts/analyst.ts, report.ts
  'There is no post "{id}" in the table; cite postId values from the input.':
    "لا يوجد منشور «{id}» في الجدول.",
  "Post {id} is listed twice.": "المنشور {id} مكرر.",
  "A learning needs at least {count} distinct posts as evidence.": {
    two: "يحتاج الدرس المستفاد إلى منشورين مختلفين على الأقل كدليل.",
    few: "يحتاج الدرس المستفاد إلى {count} منشورات مختلفة على الأقل كدليل.",
    other: "يحتاج الدرس المستفاد إلى {count} منشورًا مختلفًا على الأقل كدليل.",
  },
  "List each platform once.": "اذكر كل منصة مرة واحدة.",
  "List each post type once.": "اذكر كل نوع منشور مرة واحدة.",
  "The evidence includes {types} posts; include their types.":
    "يضم الدليل منشورات من نوع {types}. أضف أنواعها.",
  '{metric} is a category: use direction "equals" with threshold null, and let the evidence posts share the category.':
    "{metric} تصنيف وليس رقمًا، لذلك يجب أن تشترك منشورات الدليل في التصنيف نفسه.",
  "The evidence posts must share one {metric}; these have {values}.":
    "يجب أن تشترك منشورات الدليل في قيمة واحدة ({metric})، وقيمها هنا {values}.",
  "{metric} is numeric: give the threshold the learning is about.":
    "{metric} رقم، فحدّد القيمة التي يدور حولها الدرس المستفاد.",
  "A time bucket is an integer from 0 to {last}.": "فترة اليوم رقم صحيح من 0 إلى {last}.",
  "Evidence must have {metric} {side}; these don't: {posts}.":
    "يجب أن تكون قيمة {metric} في الدليل {side}، وهذه ليست كذلك: {posts}.",
  "{posts} fit the finding only on platforms appliesTo doesn't list; add those platforms or leave the posts out.":
    "تنطبق النتيجة على {posts} في منصات غير مذكورة فقط. أضف المنصات أو استبعد المنشورات.",
  "The lift is measured over every post the finding describes within appliesTo; these fit it too and must be cited: {posts}.":
    "يُقاس الأثر على كل المنشورات التي تنطبق عليها النتيجة، وهذه منها ويجب ذكرها: {posts}.",
  "Is {length} characters; keep it under {most}.": {
    by: "length",
    few: "طوله {length} أحرف، والحد الأقصى {most}.",
    many: "طوله {length} حرفًا، والحد الأقصى {most}.",
    other: "طوله {length} حرف، والحد الأقصى {most}.",
  },

  // packages/shared/src/contracts/media-buyer.ts
  "Is zero or negative; give every platform you list a positive amount.":
    "المبلغ صفر أو أقل. حدّد لكل منصة مبلغًا أكبر من صفر.",
  "Is zero or negative.": "المبلغ صفر أو أقل.",
  "The flight ends ({end}) before it starts ({start}).":
    "تنتهي فترة الإعلان ({end}) قبل أن تبدأ ({start}).",
  "The flight {start} to {end} is outside the campaign window {from} to {to}.":
    "فترة الإعلان من {start} إلى {end} خارج مدة الحملة (من {from} إلى {to}).",
  "The target must be above zero.": "يجب أن يكون الهدف أكبر من صفر.",
  "A percentage target cannot be above 100.": "لا يمكن أن تتجاوز النسبة المستهدفة 100.",
  "The platform budgets add up to {sum} but the budget is {budget}. They must add up to exactly the budget (difference {difference}).":
    "مجموع ميزانيات المنصات {sum} بينما الميزانية {budget}. يجب أن يتطابقا (الفرق {difference}).",
  "p{number} is boosted twice on {platform}.": "ترويج p{number} على {platform} مكرر.",
  "p{number} is not a post of this campaign.": "p{number} ليس من منشورات هذه الحملة.",
  "p{number} is not published on {platform}.": "لا يُنشر p{number} على {platform}.",
  "p{number} goes out on {date}, after the {platform} flight ends ({end}).":
    "يُنشر p{number} في {date}، بعد انتهاء فترة الإعلان على {platform} \u200f({end}).",
  "Boosts and tests on {platform} come to {sum}, more than its budget of {budget}.":
    "مجموع الترويج والاختبارات على {platform} هو {sum}، أكثر من ميزانيته ({budget}).",
  "Ad copy for {post} on {platform} is listed twice.": "نص إعلان {post} على {platform} مكرر.",
  "p{number} is not boosted on {platform}; write ad copy only for boosted posts.":
    "لا يُروَّج p{number} على {platform}. اكتب نصوص الإعلانات للمنشورات المروَّجة فقط.",
  "p{number} is boosted on {platform} but has no ad copy.":
    "يُروَّج p{number} على {platform} دون نص إعلان.",
});

/** Pieces of the rules above: when a hook should land. */
const ruleParts: Dictionary = {
  "at {time}s or earlier": "عند الثانية {time} أو قبلها",
  "at {time}s or later": "عند الثانية {time} أو بعدها",
  "between {start}s and {end}s": "بين الثانية {start} والثانية {end}",
  "below {time}s": "قبل الثانية {time}",
  "at or above {value}": "{value} أو أكثر",
  "equal to {value}": "تساوي {value}",
};

/** What the services we pay for answer when the money runs out: the errors a person can act on. */
const providerAnswers: Dictionary = {
  higgsfield: "Higgsfield",
  ...reasons({
    "Your credit balance is too low to complete this request. Please top up your balance and try again.":
      "الرصيد لدى المزوّد لا يكفي لهذا الطلب. اشحن الرصيد ثم أعد المحاولة.",
    "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.":
      "رصيد حساب Anthropic لا يكفي لتشغيل الوكلاء. اشحن الرصيد من صفحة الفوترة في الحساب.",
  }),
};

export const server: Dictionary = withOpenings({
  ...providerAnswers,
  ...sharedLabels,
  ...zodDefaults,
  ...dtoMessages,
  ...notFound,
  ...generalErrors,
  ...accountErrors,
  ...clientErrors,
  ...chatErrors,
  ...postErrors,
  ...uploadErrors,
  ...designErrors,
  ...scheduleErrors,
  ...calledOff,
  ...slotReasons,
  ...scheduleProblems,
  ...publishRules,
  ...publishFailures,
  ...socialAccounts,
  ...clientFacing,
  ...teamWork,
  ...steps,
  ...stops,
  ...alerts,
  ...chatNotes,
  ...campaignRecord,
  ...health,
  ...rules,
  ...ruleParts,
});

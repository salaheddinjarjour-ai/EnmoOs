import type { Dictionary } from "../index";

/**
 * The Team (its agents, the map, teaching), Developer (status, health, integrations, updates) and
 * how the server runs.
 */
export const team: Dictionary = {
  // The Team's tabs and header.
  Roster: "الوكلاء",
  Map: "الخريطة",
  Teach: "التعليم",
  "Team sections": "أقسام فريق الوكلاء",
  "The eight agents that run a brief, what each one knows, and how work moves between them.":
    "الوكلاء الثمانية الذين ينفّذون البريف، وما يعرفه كل منهم، وكيف ينتقل العمل بينهم.",
  "Every agent also reads the client's own profile and skill file":
    "يقرأ كل وكيل أيضًا ملف العميل وملف المعرفة الخاص به",
  "{count} notes · {taught} taught": {
    one: "ملاحظة واحدة · من تعليم الفريق: {taught}",
    two: "ملاحظتان · من تعليم الفريق: {taught}",
    few: "{count} ملاحظات · من تعليم الفريق: {taught}",
    many: "{count} ملاحظة · من تعليم الفريق: {taught}",
    other: "{count} ملاحظة · من تعليم الفريق: {taught}",
  },
  "{count} notes": {
    one: "ملاحظة واحدة",
    two: "ملاحظتان",
    few: "{count} ملاحظات",
    many: "{count} ملاحظة",
    other: "{count} ملاحظة",
  },
  "View current work": "عرض العمل الجاري",

  // Roster: who does what, and the craft notes.
  "Who does what": "من يفعل ماذا",
  "{count} notes across {agents} agents · {taught} taught by the team": {
    one: "ملاحظة واحدة · عدد الوكلاء: {agents} · من تعليم الفريق: {taught}",
    two: "ملاحظتان · عدد الوكلاء: {agents} · من تعليم الفريق: {taught}",
    few: "{count} ملاحظات · عدد الوكلاء: {agents} · من تعليم الفريق: {taught}",
    many: "{count} ملاحظة · عدد الوكلاء: {agents} · من تعليم الفريق: {taught}",
    other: "{count} ملاحظة · عدد الوكلاء: {agents} · من تعليم الفريق: {taught}",
  },
  "{count} notes across {agents} agents": {
    one: "ملاحظة واحدة · عدد الوكلاء: {agents}",
    two: "ملاحظتان · عدد الوكلاء: {agents}",
    few: "{count} ملاحظات · عدد الوكلاء: {agents}",
    many: "{count} ملاحظة · عدد الوكلاء: {agents}",
    other: "{count} ملاحظة · عدد الوكلاء: {agents}",
  },
  Taught: "من تعليم الفريق",
  "team v{version}": "نسخة الفريق {version}",
  "Taught in the Team tab": "أضافها الفريق من تبويب التعليم",
  "{agent} in a brief": "دور {agent} في البريف",
  "What it is asked for": "ما يُطلب منه",
  "Craft notes the {agent} carries": "الملاحظات المهنية لدى {agent}",
  "Craft notes": "الملاحظات المهنية",
  "The same text the agents read, word for word": "الملاحظات نفسها التي يعمل بها الوكلاء",
  "Carried by {agents}.": "يعمل بها: {agents}.",
  "Read the notes": "قراءة الملاحظات",
  "Hide the notes": "إخفاء الملاحظات",

  // Current work.
  "Current work": "العمل الجاري",
  "Campaigns with agents at work": "حملات يعمل عليها الوكلاء الآن",
  "Loading the current work": "جارٍ تحميل العمل الجاري",
  "Needs someone": "بحاجة إلى شخص",
  "an agent last moved {time}": "آخر حركة لوكيل {time}",
  "Agents: {campaign}": "الوكلاء: {campaign}",
  "Activity: {campaign}": "النشاط: {campaign}",
  "No agent is working on a campaign right now. A campaign shows here while its agents have tasks in hand, from the moment its plan is approved.":
    "لا يعمل أي وكيل على حملة الآن. تظهر الحملة هنا منذ الموافقة على خطتها، وما دام لدى وكلائها مهام قيد التنفيذ.",
  "{agents} at work": "يعمل الآن: {agents}",
  "{count} tasks waiting their turn": {
    one: "مهمة واحدة تنتظر دورها",
    two: "مهمتان تنتظران دورهما",
    few: "{count} مهام تنتظر دورها",
    many: "{count} مهمة تنتظر دورها",
    other: "{count} مهمة تنتظر دورها",
  },
  "{count} tasks waiting on a render": {
    one: "مهمة واحدة تنتظر انتهاء التوليد",
    two: "مهمتان تنتظران انتهاء التوليد",
    few: "{count} مهام تنتظر انتهاء التوليد",
    many: "{count} مهمة تنتظر انتهاء التوليد",
    other: "{count} مهمة تنتظر انتهاء التوليد",
  },
  "{count} tasks escalated, needs someone": {
    one: "مهمة واحدة متوقفة وبحاجة إلى تدخّل شخص",
    two: "مهمتان متوقفتان وبحاجة إلى تدخّل شخص",
    few: "{count} مهام متوقفة وبحاجة إلى تدخّل شخص",
    many: "{count} مهمة متوقفة وبحاجة إلى تدخّل شخص",
    other: "{count} مهمة متوقفة وبحاجة إلى تدخّل شخص",
  },
  "{count} tasks stopped by its budget, needs someone": {
    one: "مهمة واحدة أوقفها حدّ الميزانية، وهي بحاجة إلى شخص",
    two: "مهمتان أوقفهما حدّ الميزانية، وهما بحاجة إلى شخص",
    few: "{count} مهام أوقفها حدّ الميزانية، وهي بحاجة إلى شخص",
    many: "{count} مهمة أوقفها حدّ الميزانية، وهي بحاجة إلى شخص",
    other: "{count} مهمة أوقفها حدّ الميزانية، وهي بحاجة إلى شخص",
  },

  // The agent map.
  "idle##agent": "متفرّغ",
  "queued##agent": "في الانتظار",
  "working##agent": "يعمل الآن",
  "just finished": "انتهى للتو",
  "needs a person": "بحاجة إلى شخص",
  "Agent connection map": "خريطة ترابط الوكلاء",
  "All briefs": "كل طلبات البريف",
  "Stop replay": "إيقاف العرض",
  "Replay {campaignName}": "إعادة عرض {campaignName}",
  "No brief has run for this filter yet": "لم يُنفَّذ أي بريف ضمن هذا الاختيار بعد",
  "Replay last brief": "إعادة عرض آخر بريف",
  "Agents and the handoffs between them": "الوكلاء وتسليم العمل بينهم",
  "{from} → {to}: {handoff}": "{from} ← {to}: {handoff}",
  "{agent}, {state}": "{agent}، {state}",

  // The line above the map, and the replay.
  "{count} tasks queued, nothing running yet.": {
    one: "مهمة واحدة في الانتظار، ولم يبدأ التنفيذ بعد.",
    two: "مهمتان في الانتظار، ولم يبدأ التنفيذ بعد.",
    few: "{count} مهام في الانتظار، ولم يبدأ التنفيذ بعد.",
    many: "{count} مهمة في الانتظار، ولم يبدأ التنفيذ بعد.",
    other: "{count} مهمة في الانتظار، ولم يبدأ التنفيذ بعد.",
  },
  "Quiet: {count} tasks need a person.": {
    one: "لا عمل جارٍ الآن: مهمة واحدة بحاجة إلى شخص.",
    two: "لا عمل جارٍ الآن: مهمتان بحاجة إلى شخص.",
    few: "لا عمل جارٍ الآن: {count} مهام بحاجة إلى شخص.",
    many: "لا عمل جارٍ الآن: {count} مهمة بحاجة إلى شخص.",
    other: "لا عمل جارٍ الآن: {count} مهمة بحاجة إلى شخص.",
  },
  "Quiet: nothing is running.": "لا عمل جارٍ الآن.",
  "{count} more agents working.": {
    one: "يعمل معه وكيل آخر.",
    two: "يعمل معه وكيلان آخران.",
    few: "يعمل معه {count} وكلاء آخرين.",
    many: "يعمل معه {count} وكيلًا آخر.",
    other: "يعمل معه {count} وكيل آخر.",
  },
  "{agent} is working on {postRef} for {clientName}":
    "{agent} يعمل على {postRef} لصالح {clientName}",
  "{agent} is working on {postRef}": "{agent} يعمل على {postRef}",
  "{agent} is working for {clientName}": "{agent} يعمل لصالح {clientName}",
  "{agent} is working": "{agent} يعمل الآن",
  "setting the angles {postRef}": "تحديد زاوية {postRef}",
  "setting the angles##task": "تحديد الزوايا",
  "writing {postRef}": "كتابة {postRef}",
  "writing##task": "كتابة",
  "directing {postRef}": "إخراج {postRef}",
  "directing##task": "إخراج بصري",
  "adapting {postRef}": "تجهيز {postRef} للمنصات",
  "adapting##task": "تجهيز للمنصات",
  "checking {postRef}": "مراجعة {postRef}",
  "checking##task": "مراجعة",
  "{step}/{steps} · {agent} {work}": "{step}/{steps} · {agent}: {work}",
  "Done: {count} steps for {campaignName}.": {
    one: "اكتمل العرض: خطوة واحدة في {campaignName}.",
    two: "اكتمل العرض: خطوتان في {campaignName}.",
    few: "اكتمل العرض: {count} خطوات في {campaignName}.",
    many: "اكتمل العرض: {count} خطوة في {campaignName}.",
    other: "اكتمل العرض: {count} خطوة في {campaignName}.",
  },

  // The agent picked on the map.
  "Needs a person": "بحاجة إلى شخص",
  "{work} for {clientName} and {count} more.": {
    one: "{work} لصالح {clientName}، ومهمة أخرى.",
    two: "{work} لصالح {clientName}، ومهمتان أخريان.",
    few: "{work} لصالح {clientName}، و{count} مهام أخرى.",
    many: "{work} لصالح {clientName}، و{count} مهمة أخرى.",
    other: "{work} لصالح {clientName}، و{count} مهمة أخرى.",
  },
  "{work} for {clientName}.": "{work} لصالح {clientName}.",
  "{count} tasks queued.": {
    one: "مهمة واحدة في الانتظار.",
    two: "مهمتان في الانتظار.",
    few: "{count} مهام في الانتظار.",
    many: "{count} مهمة في الانتظار.",
    other: "{count} مهمة في الانتظار.",
  },
  "{count} tasks need a person.": {
    one: "مهمة واحدة بحاجة إلى شخص.",
    two: "مهمتان بحاجة إلى شخص.",
    few: "{count} مهام بحاجة إلى شخص.",
    many: "{count} مهمة بحاجة إلى شخص.",
    other: "{count} مهمة بحاجة إلى شخص.",
  },
  "Idle.": "متفرّغ الآن.",
  "Agent details": "تفاصيل الوكيل",
  "Pick an agent to see what it is doing and what it knows.":
    "اختر وكيلًا لترى ما يعمل عليه وما يعرفه.",
  "Close agent details": "إغلاق تفاصيل الوكيل",
  "Live tasks": "المهام الجارية",
  "Nothing right now.": "لا شيء الآن.",
  Expertise: "الخبرات",
  "Read the notes in the roster": "قراءة الملاحظات في تبويب الوكلاء",

  // Teach.
  Undone: "تم التراجع",
  "New note": "ملاحظة جديدة",
  Updated: "تم التحديث",
  "Set aside##proposal": "تمت التنحية",
  "The team learned from it": "تعلّم الوكلاء منها",
  "Proposals are ready to review": "المقترحات جاهزة للمراجعة",
  "The material could not be read. Try again.": "تعذّرت قراءة المادة. حاول مرة أخرى.",
  "Teach the team": "تعليم الوكلاء",
  "Notes for the team": "ملاحظات للوكلاء",
  "Paste notes here, or drop a PDF, Word, Markdown or text file":
    "الصق الملاحظات هنا، أو أفلت ملف PDF أو Word أو Markdown أو ملفًا نصيًا",
  "Choose a file": "اختيار ملف",
  "How to apply what the team learns": "طريقة تطبيق ما يتعلّمه الوكلاء",
  "Auto-assign": "توزيع تلقائي",
  "The right agents learn at once; one undo takes the whole upload back.":
    "يتعلّم الوكلاء المعنيون فورًا، وتراجع واحد يلغي أثر المادة كلها.",
  "You pick what each agent learns before anything changes.":
    "تختار ما يتعلّمه كل وكيل قبل أن يتغيّر أي شيء.",
  "Managers and admins teach the team.": "تعليم الوكلاء متاح للمديرين والمشرفين.",
  "Undone: the notes are as they were": "تم التراجع: عادت الملاحظات كما كانت",
  "What changed": "ما الذي تغيّر",
  "{characters} characters read": "عدد الأحرف المقروءة: {characters}",
  "Routed to {client}'s skill file (version {version}).":
    "أُضيفت إلى ملف المعرفة الخاص بالعميل {client} (النسخة {version}).",
  "Routed to {client}'s skill file.": "أُضيفت إلى ملف المعرفة الخاص بالعميل {client}.",
  Proposals: "المقترحات",
  "No note was changed.": "لم تتغيّر أي ملاحظة.",
  "Agent for {proposal}": "الوكيل الذي يتعلّم {proposal}",
  "What to do with {proposal}": "الإجراء بشأن {proposal}",
  "Update the note": "تحديث الملاحظة",
  "Add the note": "إضافة الملاحظة",
  "Hide the note": "إخفاء الملاحظة",
  "Show what changed": "عرض ما تغيّر",
  "Show the note": "عرض الملاحظة",
  "See it on the {agent}'s card": "عرضها على بطاقة {agent}",
  "{count} min ago": {
    one: "قبل دقيقة",
    two: "قبل دقيقتين",
    few: "قبل {count} دقائق",
    many: "قبل {count} دقيقة",
    other: "قبل {count} دقيقة",
  },
  "{count} h ago": {
    one: "قبل ساعة",
    two: "قبل ساعتين",
    few: "قبل {count} ساعات",
    many: "قبل {count} ساعة",
    other: "قبل {count} ساعة",
  },
  "Recent uploads": "آخر المواد المضافة",
  "Nothing taught yet.": "لم يُضَف أي تعليم بعد.",
  "Drop a PDF, Word (.docx), Markdown or text file.":
    "أفلت ملف PDF أو Word (DOCX) أو Markdown أو ملفًا نصيًا.",
  "That file is larger than {size} MB.": "حجم هذا الملف أكبر من {size} ميغابايت.",
  "Pasted notes": "ملاحظات ملصقة",
  "Added: ": "أُضيف: ",
  "Removed: ": "حُذف: ",
  "+{count} lines": {
    one: "إضافة سطر واحد",
    two: "إضافة سطرين",
    few: "إضافة {count} أسطر",
    many: "إضافة {count} سطرًا",
    other: "إضافة {count} سطر",
  },
  "-{count} lines": {
    one: "حذف سطر واحد",
    two: "حذف سطرين",
    few: "حذف {count} أسطر",
    many: "حذف {count} سطرًا",
    other: "حذف {count} سطر",
  },

  // Developer: its tabs and Status.
  Integrations: "التكاملات",
  Updates: "التحديثات",
  "Developer isn't open to your role.": "صفحة المطوّر غير متاحة لدورك.",
  "It holds the system's status, its outside connections, usage and updates. Ask an admin or manager.":
    "فيها حالة النظام والخدمات الخارجية المتصلة به والاستخدام والتحديثات. اسأل مشرفًا أو مديرًا.",
  "How the system runs, what it is connected to, what it uses, and what changed.":
    "كيف يعمل النظام، وبماذا يتصل، وماذا يستهلك، وما الذي تغيّر فيه.",
  "What is ready": "الجاهزية",
  "Loading what is ready": "جارٍ تحميل حالة الجاهزية",
  "The server didn't say what is ready. Check that the API is up, then try again.":
    "لم يُبلغ الخادم عمّا هو جاهز. تأكد من أن خادم API يعمل، ثم حاول مرة أخرى.",
  "Keys live in server settings; this page shows readiness, never credentials.":
    "المفاتيح محفوظة في إعدادات الخادم. تعرض هذه الصفحة الجاهزية فقط، ولا تعرض بيانات الدخول أبدًا.",

  // Status: the four cards.
  Instagram: "إنستغرام",
  Facebook: "فيسبوك",
  "Image generation": "توليد الصور",
  "Stand-in images": "صور مؤقتة",
  "Pictures are placeholders: Higgsfield isn't called.": "الصور مؤقتة: لا تُستدعى خدمة Higgsfield.",
  "Set up": "مُعدّ",
  "The server is set up to have Higgsfield make the pictures.":
    "الخادم مُعدّ لتوليد الصور عبر Higgsfield.",
  "Video generation": "توليد الفيديو",
  "First clip only": "المقطع الأول فقط",
  "No video engine on this server, and no video model is set (HIGGSFIELD_VIDEO_MODEL): a video goes out as the still picture of its first scene, its text only in previews.":
    "لا يوجد محرك فيديو على هذا الخادم، ولم يُحدَّد نموذج فيديو (HIGGSFIELD_VIDEO_MODEL): يُنشر الفيديو كصورة ثابتة من مشهده الأول، ولا يظهر نصه إلا في المعاينة.",
  "No video engine on this server: a video goes out as its first scene, its text only in previews.":
    "لا يوجد محرك فيديو على هذا الخادم: يُنشر المشهد الأول فقط من الفيديو، ولا يظهر نصه إلا في المعاينة.",
  "Stand-in clips": "مقاطع مؤقتة",
  "{engine} is set up to join the scenes, but the clips are placeholders.":
    "تم إعداد {engine} لدمج المشاهد، لكن المقاطع نفسها مؤقتة.",
  "Stills only": "صور ثابتة فقط",
  "No video model is set on the server (HIGGSFIELD_VIDEO_MODEL), so a video is made of still pictures, joined by {engine}.":
    "لم يُحدَّد نموذج فيديو على الخادم (HIGGSFIELD_VIDEO_MODEL)، لذلك يتكوّن الفيديو من صور ثابتة يدمجها {engine}.",
  "Higgsfield makes the clips and {engine} is set up to join them; nothing here shows it has run.":
    "تُولَّد المقاطع عبر Higgsfield، وتم إعداد {engine} لدمجها. لا شيء هنا يثبت أن ذلك جُرّب فعلًا.",
  "A client's posts go out only where its account is connected.":
    "لا تُنشر منشورات العميل إلا على المنصات التي رُبط حسابه بها.",
  "Dry run": "نشر تجريبي",
  "Nothing is posted: each post is checked and simulated.":
    "لا يُنشر شيء: يُفحص كل منشور ويُحاكى نشره فقط.",
  "Test runs only": "نشر تجريبي فقط",
  "No platform's app keys are set, so every post goes out as a test.":
    "لم تُضبط مفاتيح التطبيق لأي منصة، لذلك يبقى نشر كل منشور تجريبيًا.",
  "Live##publishing": "نشر فعلي",
  "Partly live": "نشر فعلي جزئيًا",
  "Live on {live}; {test} as a test.": "نشر فعلي على {live}، وتجريبي على {test}.",
  "Live on {live}.": "نشر فعلي على {live}.",
  "TikTok shows posts only to the account until it audits the app.":
    "تبقى منشورات تيك توك مرئية لصاحب الحساب وحده إلى أن تراجع المنصة التطبيق وتعتمده.",
  Analytics: "التحليلات",
  "Test runs get simulated numbers; this server leaves them out of Results.":
    "تحصل المنشورات التجريبية على أرقام غير حقيقية، ولا يعرضها هذا الخادم في صفحة النتائج.",
  "Test runs get simulated numbers, marked as test numbers in Results.":
    "تحصل المنشورات التجريبية على أرقام غير حقيقية، وتظهر في صفحة النتائج بعلامة «أرقام تجريبية».",
  "The server has keys to read numbers from {platforms}; a test run's numbers are still simulated.":
    "لدى الخادم مفاتيح لقراءة الأرقام من {platforms}. أما أرقام النشر التجريبي فتبقى غير حقيقية.",
  "Not connected": "غير متصل",
  "No platform's app keys are set on the server, so posts can't be measured.":
    "لم تُضبط مفاتيح التطبيق لأي منصة على الخادم، لذلك لا يمكن قياس أداء المنشورات.",

  // Status: Runtime, in rows.
  Runtime: "بيئة التشغيل",
  Model: "النموذج",
  "A stand-in (test answers, Claude isn't called)":
    "بديل تجريبي (إجابات اختبار دون استدعاء Claude)",
  "A stand-in (placeholder images)": "بديل تجريبي (صور مؤقتة)",
  Transcripts: "تفريغ الكلام",
  "Not reported (the API runs an older version)": "غير معروف (خادم API يعمل بإصدار أقدم)",
  "A stand-in (sample text, not what was said)": "بديل تجريبي (نص نموذجي، وليس ما قيل فعلًا)",
  "OpenAI-compatible service": "خدمة متوافقة مع OpenAI",
  "Dry run (nothing is posted)": "نشر تجريبي (لا يُنشر شيء)",
  "Live (posts go out on the connected accounts)":
    "نشر فعلي (تُنشر المنشورات على الحسابات المتصلة)",
  "File storage": "تخزين الملفات",
  "Recordings private": "خصوصية التسجيلات",
  Yes: "نعم",
  "No (they sit in the public bucket, protected only by an unguessable link)":
    "لا (محفوظة في مساحة التخزين العامة، ولا يحميها إلا رابط يصعب تخمينه)",

  // Updates.
  "Running build: {build}": "الإصدار الذي يعمل الآن: {build}",
  "Running build: not a packaged build": "الإصدار الذي يعمل الآن: نسخة تطوير لم تُحزَم للنشر",
  "new##change": "جديد",
  "improved##change": "تحسين",
  "fixed##change": "إصلاح",
  "security##change": "أمان",

  // Health: the causes and what Retry can do.
  "Stuck work": "عمل متوقف",
  "A setting": "إعداد",
  "A code fault": "خلل في البرنامج",
  "Not known yet": "غير معروف بعد",
  "Something in the app moves it.": "يمكن تحريكه من داخل التطبيق.",
  "Changed in the server's settings or the client's accounts.":
    "يُعالَج من إعدادات الخادم أو من حسابات العميل.",
  "Needs a release. Nothing here can fix it.": "يحتاج إلى إصدار جديد، ولا يمكن إصلاحه من هنا.",
  "This kind of failure has no explanation yet.": "لا تفسير لهذا النوع من الأعطال بعد.",
  "Retry should pass": "يُتوقع أن تنجح إعادة المحاولة",
  "Retry may pass": "قد تنجح إعادة المحاولة",
  "Retry is unlikely to pass": "يُستبعد أن تنجح إعادة المحاولة",
  "Retry cannot work": "لن تفيد إعادة المحاولة",

  // Health: the list.
  "Loading the health list": "جارٍ تحميل قائمة حالة النظام",
  "The health list couldn't be read.": "تعذّرت قراءة قائمة حالة النظام.",
  "This changed since you looked.": "تغيّر هذا البند منذ آخر مرة عرضته فيها.",
  "This is no longer on the list.": "لم يعد هذا البند في القائمة.",
  "Nothing needs attention.": "لا شيء بحاجة إلى انتباه.",
  "Stopped work, settings that hold the server back and the server's own faults show here.":
    "يظهر هنا العمل المتوقف، والإعدادات التي تعيق الخادم، وأعطال الخادم نفسه.",
  "Stopped work and settings that hold the server back show here. An admin also sees the server's own faults here.":
    "يظهر هنا العمل المتوقف والإعدادات التي تعيق الخادم. ويرى المشرف هنا أيضًا أعطال الخادم نفسه.",
  "Couldn't refresh. Showing what was read at {time}.":
    "تعذّر التحديث. المعروض هنا هو آخر ما قُرئ: {time}.",
  "The API doesn't know this request. It may be an older version than the web app: deploy them together.":
    "لا يعرف خادم API هذا الطلب. ربما يعمل بإصدار أقدم من تطبيق الويب: حدّث الاثنين معًا.",
  "The API answered in a form this version of the web app can't read: deploy them together.":
    "ردّ خادم API بصيغة لا يستطيع هذا الإصدار من تطبيق الويب قراءتها: حدّث الاثنين معًا.",
  "Check that the API is up, then try again.": "تأكد من أن خادم API يعمل، ثم حاول مرة أخرى.",
  "Setting:": "الإعداد:",
  "Set aside by {person}, {day}": "تمت التنحية من {person}، {day}",
  "Set aside, {day}": "تمت التنحية، {day}",
  "Set aside: {item}": "تنحية: {item}",
  "Set aside ({count})": "بنود تمت تنحيتها ({count})",
  "Set aside##list": "بنود تمت تنحيتها",
  "Bring back: {item}": "إعادة: {item}",

  // Health: this server and its settings.
  "This server": "هذا الخادم",
  "Loading this server": "جارٍ تحميل بيانات الخادم",
  "The server didn't say how it is set up.": "لم يُبلغ الخادم عن إعداداته.",
  "API build": "إصدار خادم API",
  "Web app build": "إصدار تطبيق الويب",
  Started: "بدأ التشغيل",
  "{day} {time} UTC": "{day}، {time} بتوقيت UTC",
  "The web app and the API are from different builds.": "تطبيق الويب وخادم API من إصدارين مختلفين.",
  "{id}, packaged {time}": "{id}، حُزم في {time}",
  "Not a packaged build": "نسخة تطوير لم تُحزَم للنشر",
  "not stamped": "بلا رقم إصدار",
  "Worth a look": "تستحق المراجعة",
  "All settings ({count})": "كل الإعدادات ({count})",
  "All settings, by group": "كل الإعدادات، حسب المجموعة",
  Setting: "الإعداد",
  State: "الحالة",
  Value: "القيمة",
  "Set##setting": "مضبوط",
  "Default##setting": "القيمة الافتراضية",
  "Stand-in##setting": "بديل تجريبي",
  "hidden##setting": "مخفية",
  "Values show only for modes, model names and limits. Keys, addresses and ids show only whether they are set.":
    "لا تظهر القيم إلا لأوضاع التشغيل وأسماء النماذج والحدود. أما المفاتيح والعناوين والمعرّفات فيظهر فقط إن كانت مضبوطة.",

  // Health: queues, timed jobs and events.
  Queues: "قوائم الانتظار",
  "Loading the queues": "جارٍ تحميل قوائم الانتظار",
  "The queues couldn't be read.": "تعذّرت قراءة قوائم الانتظار.",
  "Publishing and timed jobs": "النشر والمهام الدورية",
  "Publishing and timed jobs are counted, not read.":
    "يُعرض هنا عدد مهام النشر والمهام الدورية فقط، دون تفاصيلها.",
  "Running##jobs": "قيد التنفيذ",
  "Delayed##jobs": "مؤجّلة",
  "Failed##jobs": "فشلت",
  "Timed jobs": "المهام الدورية",
  "No timed job is listed.": "لا توجد مهام دورية.",
  "Missing##job": "مفقودة",
  "It is put back within a few minutes.": "تُعاد تلقائيًا خلال دقائق.",
  "Next at {time}": "الموعد التالي: {time}",
  "No next time is set": "لا موعد تاليًا محددًا",
  "Failed jobs: {queue}": "المهام التي فشلت: {queue}",
  "{count} attempts": {
    one: "محاولة واحدة",
    two: "محاولتان",
    few: "{count} محاولات",
    many: "{count} محاولة",
    other: "{count} محاولة",
  },
  "time not recorded": "الوقت غير مسجَّل",
  "Recent events": "آخر الأحداث",
  "Loading recent events": "جارٍ تحميل آخر الأحداث",
  "The server's events couldn't be read.": "تعذّرت قراءة أحداث الخادم.",
  "Build {build}": "الإصدار {build}",
  Info: "معلومة",
  Warning: "تحذير",

  // How the server runs (lib/capabilities).
  "The API answered in a form this version of the web app can't read. The two may be on different versions: deploy them together.":
    "ردّ خادم API بصيغة لا يستطيع هذا الإصدار من تطبيق الويب قراءتها. ربما يعمل كل منهما بإصدار مختلف: حدّث الاثنين معًا.",
  "The API didn't say how it runs (it answered {status}).":
    "لم يُبلغ خادم API عن حالة تشغيله (كان ردّه {status}).",
  "The API didn't say how it runs.": "لم يُبلغ خادم API عن حالة تشغيله.",
  "Test agents": "وكلاء تجريبيون",
  "The agents give fixed test answers; Claude isn't called.":
    "يعطي الوكلاء إجابات اختبار ثابتة، دون استدعاء Claude.",
  "Placeholder images": "صور مؤقتة",
  "Images are placeholders, not Higgsfield renders.": "الصور مؤقتة، وليست مولَّدة عبر Higgsfield.",
  "Nothing is posted: publishing is checked and simulated.":
    "لا يُنشر شيء: يُفحص النشر ويُحاكى فقط.",
  "Sample transcripts": "نصوص تفريغ نموذجية",
  "No transcription service is set (TRANSCRIPTION_PROVIDER), so footage and voice notes get sample text, not what was said.":
    "لم تُحدَّد خدمة لتفريغ الكلام (TRANSCRIPTION_PROVIDER)، لذلك يظهر للخامات والملاحظات الصوتية نص نموذجي، وليس ما قيل فعلًا.",
  "Shots are rendered by Higgsfield.": "تُولَّد اللقطات عبر Higgsfield.",
  "Motion · Remotion": "الحركة · Remotion",
  "Reels are rendered by Remotion: every scene in order, with transitions, animated overlays in the brand's fonts and an end card.":
    "تُنتَج الريلز عبر Remotion: كل المشاهد بترتيبها، مع الانتقالات، ونصوص متحركة بخطوط العلامة، وبطاقة ختامية.",
  "This server has no video engine (FFMPEG_PATH or VIDEO_ASSEMBLER=remotion), so a video goes out as its first scene only, and its text overlays only show in previews.":
    "لا يوجد محرك فيديو على هذا الخادم (FFMPEG_PATH أو VIDEO_ASSEMBLER=remotion)، لذلك يُنشر المشهد الأول فقط من الفيديو، ولا تظهر النصوص فوق الصورة إلا في المعاينة.",
  "TikTok private": "تيك توك: نشر خاص",
  "TikTok hasn't approved the app yet (TIKTOK_APP_AUDITED), so TikTok posts are visible to the account only.":
    "لم تعتمد تيك توك التطبيق بعد (TIKTOK_APP_AUDITED)، لذلك لا تظهر المنشورات عليها إلا لصاحب الحساب.",

  // Integrations.
  "Integrations are for Managers and Admins.": "التكاملات متاحة للمديرين والمشرفين.",
  "Ask one of them which services are connected, or what is still needed.":
    "اسأل أحدهم عن الخدمات المتصلة، أو عمّا ينقصها.",
  "Keys and tokens are set in the server's environment (the host's dashboard), never typed into this screen. This screen only shows whether each one is present.":
    "تُضبط المفاتيح ورموز الوصول في بيئة الخادم (من لوحة الاستضافة)، ولا تُكتب في هذه الشاشة أبدًا. هذه الشاشة تبيّن فقط إن كان كل منها موجودًا.",
  "What each service asks for changes: check the provider's current terms before applying. A reserved service is a place waiting for its account; nothing calls it yet.":
    "تتغيّر متطلبات كل خدمة مع الوقت: راجع الشروط الحالية لدى مزوّدها قبل تقديم الطلب. أما الخدمة المحجوزة فهي مكان جاهز ينتظر حسابه، ولا شيء يستخدمها بعد.",
  "Loading integrations": "جارٍ تحميل التكاملات",
  "The place is ready; nothing calls this service yet":
    "المكان جاهز، ولا شيء يستخدم هذه الخدمة بعد",
  "Shows up in": "تظهر في",
  "What you need": "ما تحتاج إليه",
  "Server settings": "إعدادات الخادم",
  "Per client": "لكل عميل",
  "Filled in on each client's Connections tab.":
    "تُعبّأ من تبويب «الخدمات المرتبطة» في صفحة كل عميل.",
  "The catch:": "انتبه:",
  "Official docs": "التوثيق الرسمي",
  "(opens in a new tab)": "(يُفتح في تبويب جديد)",
  Connected: "متصل",
  "Keys set": "المفاتيح مضبوطة",
  "Partly set": "مضبوط جزئيًا",
  "Not set##integration": "غير مضبوط",
  Reserved: "محجوز",
  "{present} of {count} settings present, plus {optional} optional":
    "الموجود: {present} من {count}، مع إعدادات اختيارية: {optional}",
  "{present} of {count} settings present": "الموجود: {present} من {count}",
  "Not set (optional)": "غير مضبوط (اختياري)",
  "{connected} of {count} live services connected · {reserved} more reserved for later":
    "الخدمات المتصلة: {connected} من {count} · المحجوزة لوقت لاحق: {reserved}",
  "No clients yet": "لا يوجد عملاء بعد",
  "{filled} of {count} clients have this": "متوفر لدى {filled} من {count}",

  // A client's ids at other services.
  "Meta ad account id": "معرّف الحساب الإعلاني في ميتا",
  "In Meta Ads Manager, the account ID shown in the account menu. Write it as act_ and the digits.":
    "تجده في قائمة الحساب داخل «مدير الإعلانات» في ميتا. اكتب act_\u200e ثم الأرقام.",
  "LinkedIn organization id": "معرّف صفحة الشركة في LinkedIn",
  "The number in the address of the company page's admin view.":
    "الرقم الموجود في عنوان صفحة الشركة عند فتحها كمسؤول.",
  "TikTok advertiser id": "معرّف المعلن في تيك توك",
  "In TikTok Ads Manager, the advertiser ID shown next to the account name.":
    "تجده بجانب اسم الحساب داخل «مدير الإعلانات» في تيك توك.",
  "The client's number in international format: + and the country code, no spaces.":
    "رقم العميل بالصيغة الدولية: علامة + ثم رمز الدولة، بدون مسافات.",
  "Telegram chat id": "معرّف محادثة Telegram",
  "The chat's number (a group's or channel's is negative), or @name for a public channel.":
    "رقم المحادثة (يكون سالبًا للمجموعات والقنوات)، أو اسم القناة العامة مسبوقًا بعلامة @.",
  "Google Drive folder id": "معرّف مجلد Google Drive",
  "Open the shared folder in Drive: the id is the last part of its address, after /folders/.":
    "افتح المجلد المشترك في Drive: المعرّف هو الجزء الأخير من عنوانه، بعد كلمة folders.",
  "Canva brand template id": "معرّف قالب العلامة في Canva",
  "The id of the client's brand template in Canva. Brand templates need a Canva Enterprise plan.":
    "معرّف قالب العلامة الخاص بالعميل في Canva. تحتاج قوالب العلامة إلى اشتراك Canva Enterprise.",
  "ElevenLabs voice id": "معرّف الصوت في ElevenLabs",
  "In ElevenLabs, the voice's ID in its details in the voice library.":
    "تجده في تفاصيل الصوت داخل مكتبة الأصوات في ElevenLabs.",

  // Updates: 10 December 2026.
  "Delete your account, and the privacy policy": "حذف حسابك، وسياسة الخصوصية",
  "Delete your own account from the account menu. Your name, email, WhatsApp number and password are erased, you're signed out everywhere, and your work stays with the team under “Deleted user”.":
    "يمكنك حذف حسابك بنفسك من قائمة الحساب. يُمسح اسمك وبريدك الإلكتروني ورقم واتساب وكلمة المرور، ويُسجَّل خروجك من كل مكان، ويبقى عملك لدى الفريق باسم «Deleted user».",
  "A privacy policy and a support page anyone can open, in English and Arabic, at app.enmo.marketing/privacy and /support. The account menu links to the policy.":
    "سياسة خصوصية وصفحة دعم يستطيع أي شخص فتحهما، بالعربية والإنجليزية، على app.enmo.marketing/privacy و/support. وتجد رابط السياسة في قائمة الحساب.",
  "Each person sees their own client projects": "لكل شخص مشاريع العملاء الخاصة به",
  "An Editor can be limited to their own client projects: the ones they start and the ones an admin gives them. Admins and managers still see every project.":
    "يمكن حصر المحرّر في مشاريع عملاء محددة: المشاريع التي يبدؤها، والتي يتيحها له أحد المشرفين. أما المشرفون والمديرون فيرون كل المشاريع كما كانوا.",
  "When inviting someone, choose whether they see every client project or start with only their own. Change it any time under Admin, in the Client projects column.":
    "عند دعوة شخص جديد، اختر إن كان يرى كل مشاريع العملاء أو يبدأ بمشاريع محددة فقط. ويمكن تغيير ذلك في أي وقت من صفحة الإدارة، في عمود «مشاريع العملاء».",
  "Someone limited sees only their projects' work everywhere: lists, Home, the calendar, EnmoLab, tasks and live updates. A link to another project answers as if it didn't exist.":
    "من حُصر في مشاريع محددة لا يرى إلا أعمالها في كل مكان: القوائم والرئيسية والتقويم وإنمو لاب والمهام والتحديثات المباشرة. ورابط أي مشروع آخر يظهر له كأنه غير موجود.",
  "A project's Status list changes with its stage: an offer has “Offer sent, waiting for an answer”, development has “In development”. Moving to the next stage starts it at “Not started yet”.":
    "أصبحت قائمة «الحالة» في المشروع تتغير مع مرحلته: في العرض تجد «أُرسل العرض، بانتظار الرد»، وفي التطوير «قيد التطوير». وعند الانتقال إلى المرحلة التالية تبدأ الحالة من «لم تبدأ بعد».",
  "On a phone, a project's date boxes fit the panel, and a date reads in the right order in Arabic.":
    "على الهاتف، صارت خانات التاريخ في المشروع ضمن حدود اللوحة، ويظهر التاريخ بترتيبه الصحيح في الواجهة العربية.",

  // Updates: 3 December 2026.
  "Write your requests in everyday Arabic": "اكتب طلباتك بالعربية اليومية",
  "The Manager understands everyday Arabic in any dialect, mixed with English, typing mistakes and all. It asks back only when a message could really mean two things.":
    "أصبح المدير يفهم العربية اليومية بكل اللهجات، ومع الكلمات الإنجليزية وأخطاء الكتابة. ولا يسأل إلا إذا كانت الرسالة تحتمل معنيين فعلًا.",
  "A picture asked for in a conversation is described for the image service the way a photographer would, and can be made from the client's own photos. Each one says what the Manager understood from your words.":
    "الصورة المطلوبة في محادثة تُوصف لخدمة الصور كما يصفها مصوّر، ويمكن أن تُبنى على صور العميل نفسه. وتحت كل صورة ما فهمه المدير من كلامك.",
  "Improve the request, under the message box, turns a rough note into a clear request to read and change before you send it, and asks for what is missing.":
    "زر «تحسين الطلب» تحت مربع الكتابة يحوّل الملاحظة السريعة إلى طلب واضح تقرؤه وتعدّله قبل الإرسال، ويسألك عما ينقصه.",
  "Ready requests for a reel, a post, a carousel, a story, a picture or a week of posts: fill in the lines you know and send. For a campaign you can also choose the language or dialect of the posts.":
    "طلبات جاهزة للريل والمنشور والكاروسيل والستوري والصورة ومنشورات الأسبوع: املأ الأسطر التي تعرفها وأرسل. وفي الحملة يمكنك أيضًا اختيار لغة المنشورات أو لهجتها.",
  "Help has a page on writing a clear request, with the same request said vaguely and clearly.":
    "في المساعدة صفحة عن كتابة الطلب الواضح، فيها الطلب نفسه غامضًا ثم واضحًا.",
  "A video no longer stops because its client photos have names too alike to tell apart.":
    "لم يعد الفيديو يتوقف بسبب تشابه أسماء صور العميل.",
  "Videos finish several minutes sooner, and a campaign stopped halfway no longer holds up everyone's pictures.":
    "تنتهي الفيديوهات أسرع بعدة دقائق، ولم تعد الحملة الموقوفة في منتصفها تؤخر صور الجميع.",

  // Updates: 2 December 2026.
  "ENMO OS in Arabic, on the phone, and a way back from a forgotten password":
    "ENMO OS بالعربية وعلى الهاتف، وحل لكلمة المرور المنسية",
  "ENMO OS works in Arabic, from right to left: every screen, the client's review, report and contract pages, and the messages the system writes. Switch under your name in the menu or on the sign-in page; your choice follows you to every device.":
    "أصبح ENMO OS يعمل بالعربية من اليمين إلى اليسار: كل الشاشات، وصفحات المراجعة والتقارير والعقود التي يفتحها العملاء، والرسائل التي يكتبها النظام. بدّل اللغة من قائمة اسمك أو من صفحة تسجيل الدخول، ويبقى اختيارك معك على كل أجهزتك.",
  "The AI team writes to each person in their language: plans, replies, quality notes and reports come in Arabic to whoever works in Arabic. The posts stay in the client's own language.":
    "يكتب فريق الوكلاء لكل شخص بلغته: تصل الخطط والردود وملاحظات الجودة والتقارير بالعربية إلى من يعمل بالعربية. أما المنشورات فتبقى بلغة العميل.",
  "On a phone the main places are a bar at the bottom of the screen, with the rest under More. The client picker and each place's tools sit at the top, so the work gets the whole width.":
    "على الهاتف، أصبحت الأقسام الرئيسية في شريط أسفل الشاشة، والبقية تحت «المزيد». ويبقى اختيار العميل وأدوات كل قسم في الأعلى، فيأخذ العمل عرض الشاشة كاملًا.",
  "ENMO OS can be added to the home screen and opens like an app: Share, then Add to Home Screen on an iPhone; the browser's menu, then Install app on Android.":
    "يمكن إضافة ENMO OS إلى الشاشة الرئيسية ليفتح مثل أي تطبيق: على iPhone من «مشاركة» ثم «إضافة إلى الشاشة الرئيسية»، وعلى Android من قائمة المتصفح ثم «تثبيت التطبيق».",
  "Windows open as sheets from the bottom on a phone, with their buttons always in reach. Pull one down to close it.":
    "تفتح النوافذ على الهاتف من أسفل الشاشة، وأزرارها دائمًا في متناول اليد. اسحب النافذة إلى الأسفل لإغلاقها.",
  "Tasks show one column at a time on a phone, the calendar shows the whole month with a dot for each post, and projects swipe from stage to stage.":
    "على الهاتف، تعرض المهام عمودًا واحدًا في كل مرة، ويعرض التقويم الشهر كاملًا مع نقطة لكل منشور، وتنتقل المشاريع من مرحلة إلى أخرى بالسحب.",
  "Buttons, fields and links are big enough for a thumb, and typing in a field no longer zooms the page.":
    "كبّرنا الأزرار والحقول والروابط لتناسب الإصبع، ولم تعد الصفحة تتكبّر عند الكتابة في حقل.",
  "On a phone's keyboard, Enter starts a new line in a message and the Send button sends it.":
    "في لوحة مفاتيح الهاتف، يبدأ زر الإدخال سطرًا جديدًا في الرسالة، ويرسلها زر «إرسال».",
  "The sign-in page has Forgot your password. It tells the admins, who see it in the bell and under Admin and send back a one-time link to choose a new one.":
    "أضفنا «نسيت كلمة المرور» إلى صفحة تسجيل الدخول. يصل الطلب إلى المشرفين في الإشعارات وفي صفحة الإدارة، فيرسلون رابطًا يُستخدم مرة واحدة لاختيار كلمة مرور جديدة.",
  "A reset link works once, for an hour. Only an admin can make one, after typing their own password, and using it signs the person out on every device.":
    "يعمل رابط إعادة التعيين مرة واحدة ولمدة ساعة. لا ينشئه إلا مشرف بعد كتابة كلمة مروره، وعند استخدامه يُسجَّل خروج صاحب الحساب من كل أجهزته.",

  // Updates: 26 November 2026.
  "Projects, WhatsApp, several people on a task": "المشاريع، وواتساب، وأكثر من شخص على المهمة",
  "Projects follows each client engagement stage by stage: a system from the offer to support, or a monthly service round by round, with its next step, tasks and history.":
    "يتابع قسم المشاريع كل تعاقد مع عميل مرحلة بمرحلة: نظامًا من العرض حتى الدعم، أو خدمة شهرية دورة بعد دورة، مع الخطوة التالية والمهام والسجل.",
  "A task can be given to several people, up to five, for example one to do it and one to approve it.":
    "يمكن إسناد المهمة إلى أكثر من شخص، حتى خمسة، كأن ينفّذها شخص ويوافق عليها آخر.",
  "Send on WhatsApp: a task's window has a button for each person it is given to, a project has one for its owner, and every notification in the bell can be passed to a teammate. The button opens WhatsApp with the message already written.":
    "الإرسال عبر واتساب: في نافذة المهمة زر لكل شخص أُسندت إليه، وفي المشروع زر للمسؤول عنه، ويمكن تمرير أي إشعار إلى أحد أعضاء الفريق. يفتح الزر واتساب والرسالة مكتوبة مسبقًا.",
  "Everyone can save their WhatsApp number from the account menu; an admin can fill in everyone's on the Admin page.":
    "يمكن لكل شخص حفظ رقمه على واتساب من قائمة الحساب، ويمكن للمشرف تعبئة أرقام الجميع من صفحة الإدارة.",
  "The Tasks column Waiting is now Waiting for approval.":
    "أصبح اسم عمود «في الانتظار» في المهام «بانتظار الموافقة».",

  // Updates: 15 November 2026.
  "A health list": "قائمة حالة النظام",
  "Developer has a Health tab that lists stopped work, settings that hold the server back and, for an admin, the server's own faults, each marked with one of four causes: stuck work, a setting, a code fault, or not known yet.":
    "في صفحة المطوّر تبويب جديد باسم «حالة النظام» يعرض العمل المتوقف والإعدادات التي تعيق الخادم، ويعرض للمشرف أعطال الخادم نفسه أيضًا. ولكل بند سبب من أربعة: عمل متوقف، أو إعداد، أو خلل في البرنامج، أو غير معروف بعد.",
  "A stopped step now says whether Retry can work, when the failure is one the system recognises.":
    "أصبحت الخطوة المتوقفة تبيّن إن كانت إعادة المحاولة ستنجح، حين يكون العطل مما يعرفه النظام.",
  "The Health tab also shows which build is running and how this server is set up, and says when the web app and the API are from different builds.":
    "يعرض تبويب «حالة النظام» أيضًا الإصدار الذي يعمل الآن وإعدادات الخادم، وينبّه حين يكون تطبيق الويب وخادم API من إصدارين مختلفين.",
  "Status no longer says Higgsfield makes the clips when no video model is set: it says a video is made of still pictures.":
    "لم يعد تبويب «الحالة» يقول إن المقاطع تُولَّد عبر Higgsfield عندما لا يكون نموذج الفيديو محددًا، بل يوضح أن الفيديو يتكوّن من صور ثابتة.",
  'A brief left on "thinking" by a restart is picked up again.':
    "يُستأنف الآن العمل على البريف الذي كان يبقى عالقًا على «قيد التفكير» بعد إعادة التشغيل.",
  "Retry is recorded in the audit log, with what it replaced.":
    "تُسجَّل إعادة المحاولة في سجل التدقيق، مع ما حلّت محله.",

  // Updates: 26 October 2026.
  "Briefs start again, the Team screen, Ctrl+K":
    "عودة البريف إلى العمل، وشاشة الفريق، واختصار Ctrl+K",
  "A brief can start again: the Manager's first request was being refused by the model provider for carrying too many optional fields, so every brief stopped at the intake.":
    "عاد البريف ليبدأ كالمعتاد: كان مزوّد النموذج يرفض أول طلب من المدير لكثرة الحقول الاختيارية فيه، فيتوقف كل بريف عند استلامه.",
  "When an agent fails on our side, the thread says so instead of blaming the brief, and the failure reaches the thread's activity.":
    "حين يتعطّل وكيل بسبب خلل عندنا، تقول المحادثة ذلك بدلًا من لوم البريف، ويظهر العطل في سجل نشاطها.",
  "The Team shows every agent, the steps it works on and the craft notes it works from; those notes now go into each agent's prompt.":
    "تعرض شاشة الفريق كل وكيل، والخطوات التي يعمل عليها، والملاحظات المهنية التي يستند إليها. وأصبحت هذه الملاحظات جزءًا من تعليمات كل وكيل.",
  "Ctrl+K jumps to a client or a screen, and ? lists every keyboard shortcut.":
    "ينقلك Ctrl+K إلى أي عميل أو شاشة، ويعرض مفتاح علامة الاستفهام كل اختصارات لوحة المفاتيح.",
  "A client's already delivered posts and files can be imported with the import script, so real clients and their work show up in EnmoOS.":
    "يمكن استيراد المنشورات والملفات التي سُلّمت للعميل سابقًا عبر أداة الاستيراد، فيظهر العملاء الحقيقيون وأعمالهم في ENMO OS.",
  'The Brief and the Command Center no longer show "Something went wrong" for a campaign that has no chat thread yet.':
    "لم يعد البريف ومركز القيادة يعرضان رسالة خطأ للحملة التي لا محادثة لها بعد.",
  "An imported, already approved post can be scheduled; scheduling records who approved it, and any later edit or new image reopens approval before it goes out.":
    "يمكن جدولة المنشور المستورد الذي سبقت الموافقة عليه. تُسجّل الجدولة من وافق عليه، وأي تعديل لاحق أو صورة جديدة يعيده إلى الموافقة قبل نشره.",
  "Editing the main caption carries into the platform captions, a client's change request holds a scheduled post, and a banned word found at publish time holds the post with a note and a Held alert.":
    "ينتقل تعديل الكابشن الرئيسي إلى كابشن كل منصة، ويوقف طلب التعديل من العميل المنشور المجدول. وإذا وُجدت كلمة محظورة وقت النشر، يُوقَف المنشور مع ملاحظة وتنبيه.",
  'The bell counts only what needs action, dismissals are per person, and the Command Center no longer says "All quiet" for a client with held or unscheduled posts.':
    "لا تحتسب الإشعارات إلا ما يحتاج إلى إجراء، وتجاهل الإشعار يخص صاحبه وحده. ولم يعد مركز القيادة يقول إن كل شيء هادئ لعميل لديه منشورات موقوفة أو غير مجدولة.",
  "The current client travels with the navigation under one link, phone layouts for the thread, the calendar and the Admin tables, and page titles carry the campaign or client name.":
    "يبقى العميل الحالي محددًا أثناء التنقل بين الأقسام، وأصبحت المحادثة والتقويم وجداول الإدارة مناسبة للهاتف، وتحمل عناوين الصفحات اسم الحملة أو العميل.",

  // Updates: 12 October 2026.
  "A new look, private recordings, clips become posts":
    "مظهر جديد، وتسجيلات خاصة، ومقاطع تتحول إلى منشورات",
  "The green look, and the navigation across the top of every screen.":
    "المظهر الأخضر، وشريط التنقل أعلى كل شاشة.",
  "ENMO Lab and the Calendar are reorganised to fit one screen.":
    "أعدنا ترتيب إنمو لاب والتقويم ليتسع كل منهما في شاشة واحدة.",
  "This Developer tab, for everything about how the system runs.":
    "صفحة المطوّر هذه، وفيها كل ما يخص طريقة عمل النظام.",
  "A finished clip can become a post that goes through approval and scheduling like any other.":
    "يمكن تحويل المقطع الجاهز إلى منشور يمر بالموافقة والجدولة مثل غيره.",
  "Recordings, voice notes and clips are private files that play only for signed-in team members.":
    "أصبحت التسجيلات والملاحظات الصوتية والمقاطع ملفات خاصة، لا تعمل إلا لأعضاء الفريق بعد تسجيل الدخول.",
  "26 fixes from a first-time-user walkthrough: a client's report fits a phone, an untouched contract draft can be sent, and the bell shows a client's answers first.":
    "26 إصلاحًا بعد تجربة النظام بعين مستخدم جديد: يناسب تقرير العميل شاشة الهاتف، ويمكن إرسال مسودة العقد كما هي دون تعديل، وتظهر إجابات العملاء أولًا في الإشعارات.",

  // Updates: 11 October 2026.
  "Phase 2": "المرحلة الثانية",
  "Client approval by private link.": "موافقة العميل عبر رابط خاص.",
  "Resumable uploads, voice notes and transcripts.":
    "رفع ملفات يُستأنف بعد الانقطاع، وملاحظات صوتية، وتفريغ للكلام.",
  "Brainstorm, a notebook per client.": "عصف ذهني: دفتر أفكار لكل عميل.",
  "A skill file per client, and a brand kit read from the client's website.":
    "ملف معرفة لكل عميل، وهوية بصرية تُقرأ من موقعه.",
  "Results, alerts and client reports by link.": "النتائج، والتنبيهات، وتقارير العملاء عبر رابط.",
  "Contracts accepted by link.": "قبول العقود عبر رابط.",
  "Raw footage to captioned clips.": "تحويل الخامات إلى مقاطع مع نص مكتوب على الشاشة.",
  "Media Buyer plans (advisory).": "خطط خبير الإعلانات (للاستشارة فقط).",
  "Integrations and a client's Connections.": "التكاملات، وتبويب «الخدمات المرتبطة» لكل عميل.",
  "Three independent reviews and 27 findings fixed: a post can no longer publish after the client asks for changes, one person can no longer touch another's upload in progress, and the video tool only opens local files.":
    "ثلاث مراجعات مستقلة، وإصلاح 27 ملاحظة وردت فيها: لا يُنشر المنشور بعد أن يطلب العميل تعديلات، ولا يمكن لشخص المساس بملف يرفعه غيره، ولا تفتح أداة الفيديو إلا الملفات المحلية.",

  // Updates: 10 October 2026.
  "UI revision": "تحديث الواجهة",
  "A calmer shell, the Command Center overview, ENMO Lab with Download all, a client-first Brief, plans in Approvals, the month calendar with a day dialog, and the notification bell.":
    "واجهة أهدأ، ونظرة عامة في مركز القيادة، وتنزيل كل الملفات دفعة واحدة من إنمو لاب، وبريف يبدأ بالعميل، وظهور الخطط في الموافقات، وتقويم شهري بنافذة لكل يوم، وجرس الإشعارات.",
};

import type { Dictionary } from "../index";

/*
 * The clients: their list, one client's page and its tabs, setting one up, the brand kit and the
 * skill file. \u2066 and \u2069 around a code or an address (#C8A165, https://) keep its signs on
 * the side they belong to inside an Arabic line.
 */
export const clients: Dictionary = {
  // Names used all over a client's page.
  // The mark after the comma (\u200f) makes a list of Latin words run right to left too.
  Discovery: "الاستكشاف",
  "Brand voice": "نبرة العلامة",
  "Visual style": "الأسلوب البصري",
  "Banned words": "الكلمات المحظورة",
  "Approval chain": "سلسلة الموافقات",
  "Skill file": "ملف المعرفة",
  Website: "الموقع الإلكتروني",
  Logo: "الشعار",
  Palette: "لوحة الألوان",
  Name: "الاسم",
  Optional: "اختياري",
  "Give the client a name": "اكتب اسمًا للعميل",
  "Pick at least one platform": "اختر منصة واحدة على الأقل",
  "Use the full address, starting with https://":
    "اكتب العنوان كاملًا، بدءًا من \u2066https://\u2069",
  "View only · Managers and Admins edit client settings":
    "للعرض فقط · إعدادات العميل يعدّلها المديرون والمشرفون",

  // ApprovalChainEditor, approval-chain-editor-model
  "Give the step a name": "اكتب اسمًا للخطوة",
  "{count} approvals": {
    one: "موافقة واحدة",
    two: "موافقتان",
    few: "{count} موافقات",
    many: "{count} موافقة",
    other: "{count} موافقة",
  },
  "Approval chain saved": "تم حفظ سلسلة الموافقات",
  "New approval requests follow it; ones already open keep theirs.":
    "تسري على طلبات الموافقة الجديدة، أما المفتوحة فتبقى على سلسلتها السابقة.",
  "Sign-off": "مراحل الموافقة",
  "Every post walks these steps in order. A step completes once it collects its approvals; a change request at any step sends the post back to the agents. Approve-all never skips a step.":
    "يمر كل منشور بهذه الخطوات بالترتيب. تكتمل الخطوة عندما تجمع الموافقات المطلوبة، وطلب التعديل في أي خطوة يعيد المنشور إلى الوكلاء. والموافقة على الكل لا تتخطى أي خطوة.",
  "Add step": "إضافة خطوة",
  "Restore default": "استعادة السلسلة الافتراضية",
  "{count} / {max} steps": "{count} من {max} خطوات",
  "Fix the highlighted steps to save.": "صحّح الخطوات المحاطة بالأحمر لتتمكن من الحفظ.",
  "Save approval chain": "حفظ سلسلة الموافقات",
  "Untitled step": "خطوة بلا اسم",
  "Step {number}": "الخطوة {number}",
  "Step {count}": "الخطوة {count}",
  "Move step {number} up": "نقل الخطوة {number} إلى الأعلى",
  "Move step {number} down": "نقل الخطوة {number} إلى الأسفل",
  "Remove step {number}": "إزالة الخطوة {number}",
  "Step name": "اسم الخطوة",
  "Manager review": "مراجعة المدير",
  "Approvals needed": "الموافقات المطلوبة",
  "Approver roles": "أدوار يحق لها الموافقة",
  "Named approvers": "أشخاص محددون للموافقة",
  "None: anyone in the roles above can decide.": "لا أحد: القرار لأي شخص له أحد الأدوار المحددة.",
  "The team list couldn't be loaded.": "تعذّر تحميل قائمة الفريق.",
  deactivated: "الحساب معطَّل",
  "No longer on the team": "خارج الفريق حاليًا",
  "{count} eligible approvers": {
    zero: "لا أحد يحق له الموافقة",
    one: "شخص واحد يحق له الموافقة",
    two: "شخصان يحق لهما الموافقة",
    few: "{count} أشخاص يحق لهم الموافقة",
    many: "{count} شخصًا يحق لهم الموافقة",
    other: "{count} شخص يحق لهم الموافقة",
  },
  "{names} and {count} more": {
    one: "{names} وشخص آخر",
    two: "{names} وشخصان آخران",
    other: "{names} و{count} آخرون",
  },

  // chain-health
  "Remove the named approvers who are deactivated or no longer on the team.":
    "أزل من الأشخاص المحددين كل من عُطّل حسابه أو خرج من الفريق.",
  "needs {count} approvals, but no active teammate can approve it": {
    one: "تحتاج إلى موافقة واحدة، ولا يوجد في الفريق عضو نشط يحق له الموافقة",
    two: "تحتاج إلى موافقتين، ولا يوجد في الفريق عضو نشط يحق له الموافقة",
    few: "تحتاج إلى {count} موافقات، ولا يوجد في الفريق عضو نشط يحق له الموافقة",
    other: "تحتاج إلى {count} موافقة، ولا يوجد في الفريق عضو نشط يحق له الموافقة",
  },
  "needs {required} approvals, but only {count} active teammates can approve it": {
    one: "عدد الموافقات المطلوبة {required}، ومن يحق له الموافقة عضو نشط واحد فقط",
    two: "عدد الموافقات المطلوبة {required}، ومن يحق لهم الموافقة عضوان نشطان فقط",
    few: "عدد الموافقات المطلوبة {required}، ومن يحق لهم الموافقة {count} أعضاء نشطين فقط",
    many: "عدد الموافقات المطلوبة {required}، ومن يحق لهم الموافقة {count} عضوًا نشطًا فقط",
    other: "عدد الموافقات المطلوبة {required}، ومن يحق لهم الموافقة {count} عضو نشط فقط",
  },
  "{problem}. Add approvers or ask for fewer approvals.":
    "{problem}. أضف أشخاصًا يحق لهم الموافقة، أو اطلب موافقات أقل.",
  "names an approver who is deactivated or no longer on the team":
    "تضم شخصًا حسابه معطَّل أو خرج من الفريق",
  'Step {number} "{name}": {problem}': "الخطوة {number} «{name}»: {problem}",

  // BannedWordsEditor
  "Banned words saved": "تم حفظ الكلمات المحظورة",
  "{count} on the list for {client}.": {
    zero: "القائمة فارغة للعميل {client}.",
    one: "كلمة واحدة في قائمة {client}.",
    two: "كلمتان في قائمة {client}.",
    few: "{count} كلمات في قائمة {client}.",
    many: "{count} كلمة في قائمة {client}.",
    other: "{count} كلمة في قائمة {client}.",
  },
  "Never say": "ما لا يُقال أبدًا",
  "The Copywriter steers clear of these, QA flags any draft that slips, and publishing refuses a caption that contains one. Matching ignores case; phrases work too.":
    "يتجنب كاتب المحتوى هذه الكلمات، ويكشف فحص الجودة أي مسودة تسللت إليها إحداها، ولا يُنشر كابشن يحتوي على واحدة منها. لا فرق بين الأحرف الكبيرة والصغيرة، ويمكن إضافة عبارات كاملة.",
  "Type a word or phrase, then Enter (paste a comma-separated list to add many)":
    "اكتب كلمة أو عبارة ثم اضغط Enter (أو الصق قائمة بينها فواصل لإضافة عدة كلمات)",
  "Save banned words": "حفظ الكلمات المحظورة",

  // BrandVoiceForm
  "Brand voice saved": "تم حفظ نبرة العلامة",
  Voice: "النبرة",
  "How the brand sounds: personality, vocabulary, the dos and the don'ts. Every agent reads this before it writes a word.":
    "كيف تتحدث العلامة: شخصيتها ومفرداتها، وما يُقال وما لا يُقال. يقرأ كل الوكلاء هذا النص قبل كتابة أي كلمة.",
  "Warm, confident, rooted in Gulf coffee culture.\nShort sentences. Arabic phrases welcome, never forced.\nNever salesy; never 'cheap'.":
    "دافئة وواثقة ومتجذرة في ثقافة القهوة الخليجية.\nجمل قصيرة، وعبارات محلية في مكانها بلا تكلّف.\nبلا إلحاح في البيع، وبلا كلمة «رخيص».",
  "How the client appears across ENMO OS, and when its posts go out.":
    "كيف يظهر العميل في ENMO OS، ومتى تُنشر منشوراته.",
  Slug: "الاسم المختصر",
  "Lowercase letters, digits and hyphens; used in asset paths.":
    "أحرف لاتينية صغيرة وأرقام وشرطات، ويُستخدم في مسارات الملفات.",
  "Save brand voice": "حفظ نبرة العلامة",

  // TimeZoneSelect
  "Publishing slots and the calendar use this zone.":
    "تُحسب مواعيد النشر والتقويم بهذه المنطقة الزمنية.",

  // ClientDetailScreen
  "Client not found.": "لم يُعثر على العميل.",
  "It may have been removed, or the link is wrong.": "ربما أُزيل العميل، أو أن الرابط غير صحيح.",
  "Back to clients": "العودة إلى العملاء",
  "Loading client": "جارٍ تحميل بيانات العميل",
  Sources: "المصادر",
  Brand: "العلامة",
  Access: "الوصول",
  "A proposed profile and a brand kit wait for review":
    "ملف تعريفي مقترح وحزمة هوية بانتظار المراجعة",
  "proposal and brand kit to review": "مقترح وحزمة هوية للمراجعة",
  "A proposed profile waits for review": "ملف تعريفي مقترح بانتظار المراجعة",
  "proposal to review": "مقترح للمراجعة",
  "A brand kit is ready to review": "حزمة هوية جاهزة للمراجعة",
  "brand kit to review": "حزمة هوية للمراجعة",
  "Archived · read-only": "مؤرشف · للقراءة فقط",
  "Project open": "المشروع مفتوح",
  "Archive client": "أرشفة العميل",
  "{client} is still being set up. Nothing can be briefed for it until its project is opened.":
    "ما زال إعداد {client} جاريًا. لا يمكن إرسال أي بريف قبل فتح المشروع.",
  "Review the brand kit": "مراجعة حزمة الهوية",
  "Client settings": "إعدادات العميل",
  "The current team can't complete this chain": "لا يستطيع الفريق الحالي إكمال هذه السلسلة",
  "needs attention": "بحاجة إلى انتباه",
  "Client access": "وصول العميل",
  Contracts: "العقود",
  Connections: "الخدمات المرتبطة",
  "Archive {client}?": "أرشفة {client}؟",
  "The client is hidden from the list and its settings become read-only. Its history (campaigns, posts, assets) is kept.":
    "يختفي العميل من القائمة وتصبح إعداداته للقراءة فقط. يبقى سجله كاملًا: الحملات والمنشورات والملفات.",
  "{client} archived": "تمت أرشفة {client}",

  // ClientOverview
  "Project profile": "الملف التعريفي للمشروع",
  "Open the brand settings": "فتح إعدادات العلامة",
  "Work in this project": "العمل في هذا المشروع",
  "Nothing yet. What is asked for in Brief for {client} shows up here.":
    "لا شيء بعد. ما يُطلب في البريف لصالح {client} يظهر هنا.",
  "Updated {time}": "آخر تحديث {time}",
  "All {count} conversations": "كل المحادثات ({count})",
  "Source library": "مكتبة المصادر",
  "No files or website yet. Add them and the profile is proposed from what they say.":
    "لا توجد ملفات ولا موقع بعد. أضفها ليُقترح الملف التعريفي مما ورد فيها.",
  "New files propose an update to the profile for someone to review. They never change what was accepted on their own.":
    "الملفات الجديدة تقترح تحديثًا للملف التعريفي ليراجعه أحد أعضاء الفريق، ولا تغيّر وحدها ما سبق قبوله.",
  "Manage sources": "إدارة المصادر",
  "#{number} added": "تمت إضافة المهمة رقم {number}",
  "In To do for {client}, not given to anyone yet.":
    "أُضيفت إلى المهام المطلوبة لصالح {client}، ولم تُسند إلى أحد بعد.",
  "No open tasks for {client}.": "لا توجد مهام مفتوحة لصالح {client}.",
  "All {count} open tasks": "كل المهام المفتوحة ({count})",
  "New task for {client}": "مهمة جديدة لصالح {client}",
  "Not set yet": "غير محدد بعد",

  // client-overview-model
  "Visual keywords": "كلمات الأسلوب البصري",
  Imagery: "طابع الصور",
  "Never show": "ما لا يظهر أبدًا",
  "Words to avoid": "كلمات يجب تجنبها",
  "A proposed profile was accepted on {date} by {name}, after {count} sources were read.": {
    zero: "تم قبول ملف تعريفي مقترح في {date} من {name}، دون قراءة أي مصدر.",
    one: "تم قبول ملف تعريفي مقترح في {date} من {name}، بعد قراءة مصدر واحد.",
    two: "تم قبول ملف تعريفي مقترح في {date} من {name}، بعد قراءة مصدرين.",
    few: "تم قبول ملف تعريفي مقترح في {date} من {name}، بعد قراءة {count} مصادر.",
    many: "تم قبول ملف تعريفي مقترح في {date} من {name}، بعد قراءة {count} مصدرًا.",
    other: "تم قبول ملف تعريفي مقترح في {date} من {name}، بعد قراءة {count} مصدر.",
  },
  "A proposed profile was accepted on {date}, after {count} sources were read.": {
    zero: "تم قبول ملف تعريفي مقترح في {date}، دون قراءة أي مصدر.",
    one: "تم قبول ملف تعريفي مقترح في {date}، بعد قراءة مصدر واحد.",
    two: "تم قبول ملف تعريفي مقترح في {date}، بعد قراءة مصدرين.",
    few: "تم قبول ملف تعريفي مقترح في {date}، بعد قراءة {count} مصادر.",
    many: "تم قبول ملف تعريفي مقترح في {date}، بعد قراءة {count} مصدرًا.",
    other: "تم قبول ملف تعريفي مقترح في {date}، بعد قراءة {count} مصدر.",
  },
  "Changes made in the settings since are not shown here.":
    "ما تغيّر في الإعدادات بعد ذلك لا يُذكر هنا.",
  "No proposed profile has been accepted yet: what is here comes from the client's settings.":
    "لم يُقبل أي ملف تعريفي مقترح بعد: ما يظهر هنا مأخوذ من إعدادات العميل.",
  "A newer proposal is waiting for review.": "هناك مقترح أحدث بانتظار المراجعة.",
  "A proposed profile is waiting for review.": "هناك ملف تعريفي مقترح بانتظار المراجعة.",
  Read: "تمت القراءة",
  "Could not be read": "تعذّرت القراءة",
  "Being prepared": "قيد التجهيز",
  "Nothing in it": "بلا محتوى",
  "Not read": "لم يُقرأ",
  "Not read yet": "لم يُقرأ بعد",
  "Upload failed": "تعذّر الرفع",

  // client-files
  "The upload stopped.": "توقف الرفع.",
  "Not a file type the shelf takes.": "هذا النوع من الملفات غير مقبول هنا.",

  // ClientSetupScreen
  "Loading the client's setup": "جارٍ تحميل إعداد العميل",
  "Proposed, waiting for you": "مقترح، بانتظارك",
  "Being read": "قيد القراءة",
  "Not proposed yet": "لم يُقترح بعد",
  "{client} is set up.": "اكتمل إعداد {client}.",
  "Its project is open: brief it, review its work in EnmoLab, and change its details on the client page.":
    "المشروع مفتوح: أرسل البريف، وراجع الأعمال في إنمو لاب، وعدّل البيانات من صفحة العميل.",
  "Open the project": "فتح المشروع",
  "View only · The person setting this client up, a manager or an admin does this":
    "للعرض فقط · هذه مهمة من بدأ إعداد العميل، أو مدير أو مشرف",
  "{count} files read": {
    one: "تمت قراءة ملف واحد",
    two: "تمت قراءة ملفين",
    few: "تمت قراءة {count} ملفات",
    many: "تمت قراءة {count} ملفًا",
    other: "تمت قراءة {count} ملف",
  },
  "website read": "تمت قراءة الموقع",
  "Nothing read yet": "لم يُقرأ شيء بعد",
  "{client} is ready": "العميل {client} جاهز",
  "Its project is open. You can brief it now.": "المشروع مفتوح، ويمكنك إرسال البريف الآن.",
  "Add what you know about {client}": "إضافة ما تعرفه عن {client}",
  "Add a website or files. An agent reads them and proposes the profile, each fact with the source it came from. Nothing is kept until you accept it.":
    "أضف موقعًا إلكترونيًا أو ملفات. يقرؤها أحد الوكلاء ويقترح الملف التعريفي، مع مصدر كل معلومة. لا يُحفظ شيء حتى تقبله.",
  "Steps 2 and 3 of 3": "الخطوتان 2 و3 من 3",
  "Opening the project lets the team brief {client}. Nothing from the files or the website is added to its profile unless it was accepted; the files stay with the project as evidence.":
    "بعد فتح المشروع يستطيع الفريق إرسال البريف لصالح {client}. لا يدخل الملف التعريفي شيء من الملفات أو الموقع ما لم يُقبل، وتبقى الملفات مع المشروع مرجعًا.",
  "Client name": "اسم العميل",
  Materials: "المواد",
  "What a file or a website says is evidence, not an instruction to the agent. An agent can suggest what is true about the client; it cannot decide it.":
    "ما يرد في ملف أو موقع دليل، وليس تعليمات للوكيل. يقترح الوكيل ما يراه صحيحًا عن العميل، ولا يقرره.",
  "Open without a profile": "فتح المشروع بدون ملف تعريفي",
  "A proposed profile is waiting above. Accept what is right first, or open the project and leave it for later.":
    "هناك ملف تعريفي مقترح بالأعلى. اقبل الصحيح منه أولًا، أو افتح المشروع واتركه لوقت لاحق.",
  "Once the project is open, a manager or an admin makes any further change to its profile.":
    "بعد فتح المشروع، أي تغيير آخر في الملف التعريفي يجريه مدير أو مشرف.",
  "Website saved": "تم حفظ الموقع الإلكتروني",
  "Website removed": "تمت إزالة الموقع الإلكتروني",
  'Press "Read the material again" to have it read.': "اضغط «قراءة المواد من جديد» لقراءته.",
  "Client website": "موقع العميل الإلكتروني",
  "Optional. Read for a logo, colours, fonts and how the business describes itself.":
    "اختياري. يُقرأ بحثًا عن الشعار والألوان والخطوط، وكيف يصف العميل عمله.",
  "Save website": "حفظ الموقع",

  // ClientsScreen
  "Each client's discovery answers, brand voice, visual style, words to avoid, accounts and approvers.":
    "إجابات الاستكشاف لكل عميل، ونبرة علامته وأسلوبه البصري وكلماته المحظورة وحساباته ومن يحق له الموافقة.",
  "Search clients": "البحث في العملاء",
  "Search by name or slug": "البحث بالاسم أو الاسم المختصر",
  "Show archived": "عرض المؤرشفين",
  "No active clients.": "لا يوجد عملاء نشطون.",
  "{count} archived clients are hidden. Archived clients stay readable but can't be changed.": {
    one: "هناك عميل مؤرشف واحد لا يظهر هنا. بيانات المؤرشفين تبقى للقراءة ولا يمكن تغييرها.",
    two: "هناك عميلان مؤرشفان لا يظهران هنا. بيانات المؤرشفين تبقى للقراءة ولا يمكن تغييرها.",
    few: "هناك {count} عملاء مؤرشفين لا يظهرون هنا. بيانات المؤرشفين تبقى للقراءة ولا يمكن تغييرها.",
    many: "هناك {count} عميلًا مؤرشفًا لا يظهرون هنا. بيانات المؤرشفين تبقى للقراءة ولا يمكن تغييرها.",
    other: "هناك {count} عميل مؤرشف لا يظهرون هنا. بيانات المؤرشفين تبقى للقراءة ولا يمكن تغييرها.",
  },
  "Add a client with the answers from its discovery questionnaire: voice, look, words to avoid and approvers.":
    "أضف عميلًا بإجاباته في استبيان الاستكشاف: النبرة والمظهر والكلمات المحظورة ومن يحق له الموافقة.",
  "Start a client project with its name. You add what you know about it next.":
    "ابدأ مشروع العميل باسمه، ثم أضف ما تعرفه عنه في الخطوة التالية.",
  "No client matches <name>“{query}”</name>.": "لا يوجد عميل يطابق <name>«{query}»</name>.",
  "<badge>{count}</badge>clients including archived":
    "عدد العملاء مع المؤرشفين<badge>{count}</badge>",
  "<badge>{count}</badge>clients": "عدد العملاء<badge>{count}</badge>",

  // ProjectCard
  "Open project": "فتح المشروع",
  "Open<span> project</span>": "فتح<span> المشروع</span>",
  "{count} conversations": {
    zero: "لا محادثات",
    one: "محادثة واحدة",
    two: "محادثتان",
    few: "{count} محادثات",
    many: "{count} محادثة",
    other: "{count} محادثة",
  },
  "{count} chats": {
    zero: "لا محادثات",
    one: "محادثة واحدة",
    two: "محادثتان",
    few: "{count} محادثات",
    many: "{count} محادثة",
    other: "{count} محادثة",
  },
  "Needs you": "بحاجة إليك",
  "Checking…": "جارٍ التحقق…",
  "Couldn't be read just now": "تعذّر التحقق الآن",
  "{count}<span> posts</span> to review": {
    one: "منشور واحد<span> للمراجعة</span>",
    two: "منشوران<span> للمراجعة</span>",
    few: "{count} منشورات<span> للمراجعة</span>",
    many: "{count} منشورًا<span> للمراجعة</span>",
    other: "{count} منشور<span> للمراجعة</span>",
  },
  "Nothing<span> right now</span>": "لا شيء<span> الآن</span>",

  // ConnectAccountForm
  "Instagram user ID": "معرّف مستخدم إنستغرام",
  "Facebook page ID": "معرّف صفحة فيسبوك",
  "TikTok open_id": "معرّف تيك توك (open_id)",
  "Connected {handle}": "تم ربط {handle}",
  "{platform} is ready for {client}.": "حساب {platform} جاهز للعميل {client}.",
  Handle: "اسم المستخدم",
  "@qahwaco": "@qahwaco",
  "Display name": "الاسم الظاهر",
  "Access token": "رمز الوصول",
  "Refresh token": "رمز التجديد",
  "Token expires": "تاريخ انتهاء الرمز",
  "Leave empty for long-lived tokens.": "اتركه فارغًا للرموز طويلة الأمد.",
  Scopes: "الصلاحيات",
  "Comma or space separated. Optional.": "بينها فواصل أو مسافات. اختياري.",
  "Connect account": "ربط الحساب",

  // ConnectMetaButton, ConnectTikTokButton
  "Couldn't start the Meta sign-in": "تعذّر بدء تسجيل الدخول إلى ميتا",
  "Connect Meta": "ربط ميتا",
  "Meta sign-in needs the Meta app's credentials on the API (META_APP_ID and META_APP_SECRET). Until they are set, connect accounts with a pasted token below.":
    "يحتاج تسجيل الدخول إلى ميتا إلى بيانات تطبيق ميتا على الخادم (META_APP_ID + META_APP_SECRET). إلى أن تُضبط، اربط الحسابات بلصق رمز وصول أدناه.",
  "Couldn't start the TikTok sign-in": "تعذّر بدء تسجيل الدخول إلى تيك توك",
  "Connect TikTok": "ربط تيك توك",
  "TikTok sign-in needs the TikTok app's credentials on the API (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET). Until they are set, connect an account with a pasted token below.":
    "يحتاج تسجيل الدخول إلى تيك توك إلى بيانات تطبيق تيك توك على الخادم (TIKTOK_CLIENT_KEY + TIKTOK_CLIENT_SECRET). إلى أن تُضبط، اربط الحساب بلصق رمز وصول أدناه.",
  "<span>SELF_ONLY</span>TikTok hasn't audited the app yet, so posts go out visible to the account alone.":
    "<span>SELF_ONLY</span>لم تراجع تيك توك التطبيق بعد، لذلك لا يرى المنشورات إلا صاحب الحساب.",

  // ConnectedAccounts
  "{name} is active": "الحساب {name} نشط",
  "{name} is expired": "انتهت صلاحية الحساب {name}",
  "{name} is revoked": "أُلغيت صلاحية الحساب {name}",
  "{name} is error": "هناك خطأ في الحساب {name}",
  "Connected accounts": "الحسابات المرتبطة",
  "Pages and profiles the Publisher posts to. Tokens are encrypted at rest and never leave the API.":
    "الصفحات والحسابات التي ينشر عليها مسؤول النشر. رموز الوصول محفوظة مشفّرة ولا تغادر الخادم.",
  "Loading accounts": "جارٍ تحميل الحسابات",
  "No accounts connected yet. Connect Meta or TikTok, or paste a token below.":
    "لا توجد حسابات مرتبطة بعد. اربط ميتا أو تيك توك، أو الصق رمز وصول أدناه.",
  "No accounts connected yet. An admin connects them.":
    "لا توجد حسابات مرتبطة بعد. ربطها من صلاحية المشرفين.",
  "{platforms}: several accounts are connected and none is chosen to publish through, so nothing goes out there for real. Choose one with “Publish through this”.":
    "{platforms}: هناك عدة حسابات مرتبطة ولم يُختر أي منها للنشر، لذلك لا يُنشر شيء فعليًا. اختر حسابًا بالضغط على «النشر من هذا الحساب».",
  "{platforms}: several accounts are connected and none is chosen to publish through, so nothing goes out there for real. An admin chooses one.":
    "{platforms}: هناك عدة حسابات مرتبطة ولم يُختر أي منها للنشر، لذلك لا يُنشر شيء فعليًا. اختيار الحساب من صلاحية المشرفين.",
  "Connect with Meta": "الربط عبر ميتا",
  "Sign in with Facebook, then pick this client's Pages and the Instagram business accounts linked to them from what Meta returns. Each is connected with a long-lived token; Pages another client has can't be picked.":
    "سجّل الدخول بفيسبوك، ثم اختر من القائمة صفحات هذا العميل وحسابات إنستغرام للأعمال المرتبطة بها. يُربط كل منها برمز وصول طويل الأمد، ولا يمكن اختيار صفحة مرتبطة بعميل آخر.",
  "Connect with TikTok": "الربط عبر تيك توك",
  "Sign in as the client's TikTok creator account. It is connected at once, with a day-long access token the API keeps refreshing and a refresh token good for a year.":
    "سجّل الدخول بحساب العميل على تيك توك. يُربط الحساب فورًا برمز وصول مدته يوم يجدّده الخادم باستمرار، ورمز تجديد صالح لسنة.",
  "Connect manually": "الربط يدويًا",
  "Or paste a long-lived page or account token (a Meta system user's, say). It is stored encrypted and never shown again.":
    "أو الصق رمز وصول طويل الأمد لصفحة أو حساب (لمستخدم نظام في ميتا مثلًا). يُحفظ مشفّرًا ولا يظهر مرة أخرى.",
  "Only admins connect and disconnect accounts": "ربط الحسابات وفصلها للمشرفين فقط",
  "no expiry": "بلا تاريخ انتهاء",
  "expires {date}": "ينتهي في {date}",
  "expired {date}": "انتهى في {date}",
  Token: "رمز الوصول",
  "expiry unknown": "تاريخ الانتهاء غير معروف",
  "Expires {dateTime}": "ينتهي في {dateTime}",
  "refresh due": "حان موعد تجديده",
  "refreshes daily": "يتجدد يوميًا",
  "Refresh##token": "رمز التجديد",
  "Until TikTok audits the app, what the Publisher posts here goes out SELF_ONLY: visible to {name} alone.":
    "إلى أن تراجع تيك توك التطبيق، ما ينشره مسؤول النشر هنا يكون بخصوصية SELF_ONLY، أي لا يراه إلا {name}.",
  "Its refresh token has run out, so it can't publish. Connect TikTok again.":
    "انتهى رمز التجديد، فلم يعد النشر من هذا الحساب ممكنًا. اربط تيك توك من جديد.",
  "Permissions unknown: none were recorded with this token.":
    "الصلاحيات غير معروفة: لم تُسجَّل أي صلاحية مع هذا الرمز.",
  "Publishes, but its posts' metrics can't be read, so they are never scored: missing {scopes}. Connect it again and grant them.":
    {
      one: "النشر يعمل، لكن لا يمكن قراءة أرقام المنشورات، فلا تُقيَّم. الصلاحية الناقصة: {scopes}. اربط الحساب من جديد وامنحها.",
      two: "النشر يعمل، لكن لا يمكن قراءة أرقام المنشورات، فلا تُقيَّم. الصلاحيتان الناقصتان: {scopes}. اربط الحساب من جديد وامنحهما.",
      other:
        "النشر يعمل، لكن لا يمكن قراءة أرقام المنشورات، فلا تُقيَّم. الصلاحيات الناقصة: {scopes}. اربط الحساب من جديد وامنحها.",
    },
  "Can't publish yet: missing {scopes}. Connect it again and grant them.":
    "لا يمكن النشر بعد. الصلاحيات الناقصة: {scopes}. اربط الحساب من جديد وامنحها.",
  "The Publisher posts this client's {platform} posts here":
    "من هنا ينشر مسؤول النشر منشورات هذا العميل على {platform}",
  Publishes: "حساب النشر",
  "TikTok hasn't audited the app: posts go out visible to the account alone":
    "لم تراجع تيك توك التطبيق: لا يرى المنشورات إلا صاحب الحساب",
  "Checked##account": "آخر فحص",
  never: "لم يحدث بعد",
  "Publish through {name}": "النشر من {name}",
  "{platform} posts go to {name} now": "منشورات {platform} تُنشر الآن من {name}",
  "Posts waiting to go out there moved with it.":
    "وانتقلت إليه المنشورات التي تنتظر النشر على هذه المنصة.",
  "Couldn't publish through {name}": "تعذّر اختيار {name} للنشر",
  "Publish through this": "النشر من هذا الحساب",
  "Check {name}": "فحص {name}",
  "Check##account": "فحص",
  "Couldn't check {name}": "تعذّر فحص {name}",
  "Disconnect {name}": "فصل {name}",
  Disconnect: "فصل",
  "Disconnect {name}?": "فصل {name}؟",
  "Its token is deleted and scheduled posts for this account stop until it is connected again.":
    "يُحذف رمز الوصول، وتتوقف المنشورات المجدولة على هذا الحساب إلى أن يُربط من جديد.",
  "{name} disconnected": "تم فصل {name}",

  // accounts-model
  "Instagram · via {page}": "إنستغرام · عبر {page}",
  "Instagram · {account}": "إنستغرام · {account}",
  "Facebook Page · {id}": "صفحة فيسبوك · {id}",
  "TikTok · {account}": "تيك توك · {account}",
  "via {page}": "عبر {page}",
  "Already connected to {client}. Disconnect it there first.":
    "مرتبط بالعميل {client}. افصله من هناك أولًا.",
  "Already connected to another client. Disconnect it there first.":
    "مرتبط بعميل آخر. افصله من هناك أولًا.",
  "Each account you picked is connected with an encrypted long-lived token. Where several share a platform, choose the one the Publisher posts through.":
    "تم ربط كل حساب اخترته برمز وصول مشفّر طويل الأمد. إذا كان للمنصة أكثر من حساب، اختر الذي ينشر منه مسؤول النشر.",
  "The account can publish now. Its tokens are encrypted at rest.":
    "يمكن النشر من الحساب الآن. رموزه محفوظة مشفّرة.",
  "Choose the {provider} accounts to connect": "اختيار حسابات {provider} للربط",
  "Pick this client's Pages and Instagram accounts from what Meta returned.":
    "اختر صفحات هذا العميل وحساباته على إنستغرام من القائمة الواردة من ميتا.",
  "Couldn't connect {provider}": "تعذّر ربط {provider}",
  "Start the connection again from the client's accounts.": "ابدأ الربط من جديد من حسابات العميل.",
  "{provider} connected": "تم ربط {provider}",
  "{count} {provider} accounts connected": {
    zero: "لم يُربط أي حساب من {provider}",
    one: "تم ربط حساب واحد من {provider}",
    two: "تم ربط حسابين من {provider}",
    few: "تم ربط {count} حسابات من {provider}",
    many: "تم ربط {count} حسابًا من {provider}",
    other: "تم ربط {count} حساب من {provider}",
  },

  // MetaAccountPicker
  "Choose what to connect": "اختيار الحسابات المطلوب ربطها",
  "Meta returned every Page this Facebook sign-in can manage. Tick the ones that belong to this client, and the Instagram accounts linked to them.":
    "هذه كل الصفحات التي يديرها حساب فيسبوك المستخدم في تسجيل الدخول. حدد ما يخص هذا العميل منها، وحسابات إنستغرام المرتبطة بها.",
  "Loading the accounts Meta returned": "جارٍ تحميل الحسابات الواردة من ميتا",
  "Where several share a platform, choose the one the Publisher posts through.":
    "إذا كان للمنصة أكثر من حساب، اختر الذي ينشر منه مسؤول النشر.",
  "Accounts Meta returned": "الحسابات الواردة من ميتا",
  Connect: "ربط",
  "Connect {count} accounts": {
    one: "ربط حساب واحد",
    two: "ربط حسابين",
    few: "ربط {count} حسابات",
    many: "ربط {count} حسابًا",
    other: "ربط {count} حساب",
  },
  "Connected here": "مرتبط هنا",

  // CreateClientDialog
  "Add the client's files and website: the profile is proposed from them for you to review.":
    "أضف ملفات العميل وموقعه الإلكتروني، ليُقترح منها ملف تعريفي تراجعه بنفسك.",
  "Use the https:// link to the folder": "استخدم رابط المجلد بصيغة \u2066https://\u2069",
  "Paste the folder's full link, starting with https://":
    "الصق رابط المجلد كاملًا، بدءًا من \u2066https://\u2069",
  "Some files did not arrive": "لم تصل بعض الملفات",
  "Qahwa Co": "قهوة نور",
  "Shown across the app and in every brief.": "يظهر في التطبيق كله وفي كل بريف.",
  "Optional. Read with the files for the profile, which you review before anything is applied.":
    "اختياري. يُقرأ مع الملفات لإعداد الملف التعريفي، وتراجعه قبل تطبيق أي شيء.",
  "Client files<span>Optional. Decks, guidelines, sheets, pictures, videos. Read once the client exists.</span>":
    "ملفات العميل<span>اختياري. عروض، أدلة هوية، جداول، صور، فيديو. تُقرأ بعد إنشاء العميل.</span>",
  "Client files": "ملفات العميل",
  "Add files": "إضافة ملفات",
  "Files to upload": "الملفات المطلوب رفعها",
  "More details (you can add these later)": "تفاصيل أكثر (يمكنك إضافتها لاحقًا)",
  "Use a different questionnaire": "استخدام استبيان آخر",
  "Import discovery questionnaire (CSV)": "استيراد استبيان الاستكشاف (CSV)",
  "From the first meeting's sheet, exported as CSV: name, voice, visual style, fonts and platforms are drafted from it.":
    "من جدول الاجتماع الأول بعد تصديره بصيغة CSV: تُكتب منه مسودة الاسم والنبرة والأسلوب البصري والخطوط والمنصات.",
  "Colours from the questionnaire": "ألوان من الاستبيان",
  "Start the palette from these colours": "بدء لوحة الألوان من هذه الألوان",
  "Guessed from the colour names. The website's own colours are read after the client is created, so these are left out unless you tick this.":
    "هذه الألوان تخمين من أسمائها. ألوان الموقع نفسه تُقرأ بعد إنشاء العميل، لذلك لا تُستخدم هذه ما لم تحدد هذا الخيار.",
  "Guessed from the colour names, not the brand guidelines: check them on the Visual style tab, or add the website above to read the real ones.":
    "هذه الألوان تخمين من أسمائها، وليست من دليل الهوية: راجعها في تبويب «الأسلوب البصري»، أو أضف الموقع بالأعلى لقراءة الألوان الحقيقية.",
  "The colour codes from the questionnaire.": "رموز الألوان كما وردت في الاستبيان.",
  "Colours named: “{colours}”, with no codes to read. Add the website above to read them from the site, or set them on the Visual style tab.":
    "الألوان مذكورة بالاسم فقط: «{colours}»، بلا رموز تُقرأ. أضف الموقع بالأعلى لقراءتها منه، أو حددها في تبويب «الأسلوب البصري».",
  "Warm, confident and rooted in Gulf coffee culture. Short sentences. Never salesy.":
    "دافئة وواثقة ومتجذرة في ثقافة القهوة الخليجية. جمل قصيرة. بلا إلحاح في البيع.",
  "Drafted from the questionnaire's answers on how the brand speaks: check it. Every agent reads it before writing.":
    "مسودة من إجابات الاستبيان عن أسلوب حديث العلامة: راجعها، فكل الوكلاء يقرؤونها قبل الكتابة.",
  "Optional now. Every agent reads it before writing.":
    "اختياري الآن. كل الوكلاء يقرؤون هذا النص قبل الكتابة.",
  "Type a word or phrase, then Enter": "اكتب كلمة أو عبارة ثم اضغط Enter",
  "Captions containing any of these are blocked. Matching ignores case.":
    "يُمنع أي كابشن يحتوي على إحدى هذه الكلمات، بلا فرق بين الأحرف الكبيرة والصغيرة.",
  "For the first brief": "للبريف الأول",
  "Brand folder link": "رابط مجلد العلامة",
  "Google Drive or Dropbox. The link goes into the first brief for the Manager; pulling the files in automatically comes next.":
    "Google Drive أو Dropbox. يُضاف الرابط إلى البريف الأول ليراه المدير، أما جلب الملفات تلقائيًا فسيأتي لاحقًا.",
  "What you know so far": "ما تعرفه حتى الآن",
  "Launching a new iced line in March. Wants reels and a media plan for Jordan and the Gulf.":
    "إطلاق مشروبات مثلجة جديدة في مارس. المطلوب ريلز وخطة إعلانية للأردن والخليج.",
  "Optional. Starts the brief; you can edit it before sending.":
    "اختياري. يبدأ به البريف، ويمكنك تعديله قبل الإرسال.",
  "Have a recording of the client call? Add it as a file above, or record it in Brainstorm or when you start the brief. It is transcribed there, and the transcript can go into the brief.":
    "لديك تسجيل لمكالمة العميل؟ أضفه ملفًا بالأعلى، أو سجّله في العصف الذهني أو عند بدء البريف. يُفرَّغ الكلام هناك نصًا، ويمكن إضافة النص إلى البريف.",
  "Sending {done} of {total}…": "جارٍ إرسال {done} من {total}…",
  "Create client": "إنشاء العميل",

  // client-name, new-client
  "A client called “{name}” (archived) already exists. Continue only if this is a different business.":
    "يوجد عميل مؤرشف باسم «{name}». تابع فقط إذا كان هذا نشاطًا تجاريًا آخر.",
  "A client called “{name}” already exists. Continue only if this is a different business.":
    "يوجد عميل باسم «{name}». تابع فقط إذا كان هذا نشاطًا تجاريًا آخر.",
  "{address} belongs to “{name}”, so this client would be {next}.":
    "الاسم المختصر \u2066{address}\u2069 مستخدم للعميل «{name}»، لذلك يصبح لهذا العميل \u2066{next}\u2069.",
  "Reading {site} for a logo, colours and fonts. You review what it finds on the Profile tab before anything is applied.":
    "جارٍ قراءة {site} بحثًا عن الشعار والألوان والخطوط. تراجع النتيجة في تبويب «الملف التعريفي» قبل تطبيق أي شيء.",
  "{client} added": "تمت إضافة {client}",
  "Refine its voice, look and approval chain here.": "اضبط هنا النبرة والمظهر وسلسلة الموافقات.",

  // Discovery
  "That file couldn't be read as a questionnaire. Export the sheet as CSV and try again.":
    "تعذّرت قراءة هذا الملف كاستبيان. صدّر الجدول بصيغة CSV وأعد المحاولة.",
  "Discovery answers saved": "تم حفظ إجابات الاستكشاف",
  "{count} answers from {source}.": {
    one: "إجابة واحدة من {source}.",
    two: "إجابتان من {source}.",
    few: "{count} إجابات من {source}.",
    many: "{count} إجابة من {source}.",
    other: "{count} إجابة من {source}.",
  },
  "{count} answers from {source}, imported {date}. Every agent reads the answered ones before it plans, writes or designs.":
    {
      one: "إجابة واحدة من {source}، استُوردت في {date}. يقرأ كل الوكلاء ما أُجيب عنه قبل التخطيط أو الكتابة أو التصميم.",
      two: "إجابتان من {source}، استُوردتا في {date}. يقرأ كل الوكلاء ما أُجيب عنه قبل التخطيط أو الكتابة أو التصميم.",
      few: "{count} إجابات من {source}، استُوردت في {date}. يقرأ كل الوكلاء ما أُجيب عنه قبل التخطيط أو الكتابة أو التصميم.",
      many: "{count} إجابة من {source}، استُوردت في {date}. يقرأ كل الوكلاء ما أُجيب عنه قبل التخطيط أو الكتابة أو التصميم.",
      other:
        "{count} إجابة من {source}، استُوردت في {date}. يقرأ كل الوكلاء ما أُجيب عنه قبل التخطيط أو الكتابة أو التصميم.",
    },
  "No questionnaire yet. Import the discovery sheet (exported as CSV) so the agents work from the client's own answers.":
    "لا يوجد استبيان بعد. استورد جدول الاستكشاف (بصيغة CSV) ليعمل الوكلاء من إجابات العميل نفسه.",
  "Replace with a new CSV": "استبداله بملف CSV جديد",
  "Import questionnaire (CSV)": "استيراد الاستبيان (CSV)",
  "Not in the profile yet": "ليس في الملف التعريفي بعد",
  "No answer": "بلا إجابة",

  // discovery-model
  name: "الاسم",
  "brand voice": "نبرة العلامة",
  "visual style": "الأسلوب البصري",
  fonts: "الخطوط",
  platforms: "المنصات",
  "Filled in: {fields}.": "تم ملء: {fields}.",
  "Filled in: nothing recognised.": "لم يُملأ أي حقل: لا شيء معروف في الإجابات.",
  "Also asked for {platforms}, which EnmoOS doesn't post to yet.":
    "المطلوب أيضًا: {platforms}، ولا ينشر ENMO OS عليها بعد.",
  "All answers are kept with the client for the agents.":
    "تُحفظ كل الإجابات مع بيانات العميل ليعمل بها الوكلاء.",
  "to read on the background (a guess)": "ليُقرأ النص فوق الخلفية (تخمين)",
  "{name} (a guess)": "{name} (تخمين)",
  "(a guess)": "(تخمين)",
  "Also asked for {platforms}. EnmoOS doesn't post there yet, so plan those by hand.":
    "المطلوب أيضًا: {platforms}. لا ينشر ENMO OS عليها بعد، لذلك خطّط لها يدويًا.",
  "Colours named: “{colours}”. The palette is still the default greys: set it on the Visual style tab, or read the website on the Profile tab.":
    "الألوان المذكورة: «{colours}». ما زالت لوحة الألوان على الرماديات الافتراضية: حددها في تبويب «الأسلوب البصري»، أو اقرأ الموقع من تبويب «الملف التعريفي».",

  // EditorFrame
  "All changes saved": "كل التغييرات محفوظة",

  // NewClientScreen
  "Welcome to ENMO OS": "أهلًا بك في ENMO OS",
  "Create your first client project": "إنشاء أول مشروع لعميل",
  "Give the client a name to start. You can add what you know about it next, or later.":
    "ابدأ باسم العميل. يمكنك إضافة ما تعرفه عنه في الخطوة التالية، أو لاحقًا.",
  "Step 1 of 3": "الخطوة 1 من 3",
  "New client project": "مشروع عميل جديد",
  Required: "مطلوب",
  "Who is this work for?": "لمن هذا العمل؟",
  "Test Cafe": "مقهى تجريبي",
  "This name creates the project and appears in Brief, EnmoLab, Calendar and Results.":
    "يُنشأ المشروع بهذا الاسم، ويظهر في البريف وإنمو لاب والتقويم والنتائج.",
  "Optional. It is read for the profile you review in step 3.":
    "اختياري. يُقرأ لإعداد الملف التعريفي الذي تراجعه في الخطوة 3.",
  "The website can be added or changed on the next step.":
    "يمكن إضافة الموقع أو تغييره في الخطوة التالية.",
  "Create client & continue": "إنشاء العميل والمتابعة",
  "What happens next": "الخطوات التالية",
  "Create the project": "إنشاء المشروع",
  "Name the client.": "اكتب اسم العميل.",
  "Add materials": "إضافة المواد",
  "Files, a website, a brand guide, photos or a recording.":
    "ملفات أو موقع إلكتروني أو دليل هوية أو صور أو تسجيل.",
  "Review the profile": "مراجعة الملف التعريفي",
  "An agent proposes facts, each with the source it came from. You decide what is kept.":
    "يقترح أحد الوكلاء معلومات مع مصدر كل منها، وأنت تقرر ما يبقى.",
  "Or open an existing project": "أو فتح مشروع موجود",
  "Not creating a client today?": "لا تريد إنشاء عميل اليوم؟",
  "All {count} clients": "كل العملاء ({count})",
  "That could not be saved, so this page would only come back. Try again in a moment. ({error})":
    "تعذّر حفظ اختيارك، ولو تابعت لعادت هذه الصفحة إلى الظهور. أعد المحاولة بعد قليل. ({error})",
  "Not now": "ليس الآن",
  Now: "الآن",

  // OnboardingPanel
  "Files added": "تمت إضافة الملفات",
  "The material is read in a moment.": "تُقرأ المواد بعد لحظات.",
  Onboarding: "التعرّف على العميل",
  "The agent reads the client's files and website and proposes the profile. Nothing changes until you accept it.":
    "يقرأ الوكيل ملفات العميل وموقعه الإلكتروني ويقترح الملف التعريفي. لا يتغير شيء حتى تقبله.",
  "Loading the onboarding": "جارٍ تحميل المقترحات",
  "Add client files": "إضافة ملفات العميل",
  "Reading the material": "جارٍ قراءة المواد",
  "The proposal appears here in a minute.": "يظهر المقترح هنا خلال دقيقة.",
  Reading: "قيد القراءة",
  "Read the material again": "قراءة المواد من جديد",
  "Answers filled in": "أُضيفت الإجابات إلى الحقول",
  "Check the fields below, then accept.": "راجع الحقول أدناه، ثم اقبلها.",
  Questions: "الأسئلة",
  "The material does not say:": "لم تذكر المواد ما يلي:",
  "Send answers": "إرسال الإجابات",
  "Details · {count} sources": {
    one: "التفاصيل · مصدر واحد",
    two: "التفاصيل · مصدران",
    few: "التفاصيل · {count} مصادر",
    many: "التفاصيل · {count} مصدرًا",
    other: "التفاصيل · {count} مصدر",
  },

  // onboarding-model
  "Waiting to read": "بانتظار القراءة",
  "Could not read": "تعذّرت القراءة",
  "Set aside##status": "تمت تنحيته",
  Unreadable: "غير مقروء",
  Skipped: "تم تخطيه",
  "Reading the client's files and website…": "جارٍ قراءة ملفات العميل وموقعه الإلكتروني…",
  "Proposed {count} fields from 1 file and the website": {
    zero: "لم يُقترح أي حقل من الملف ومن الموقع",
    one: "اقتُرح حقل واحد من ملف واحد ومن الموقع",
    two: "اقتُرح حقلان من ملف واحد ومن الموقع",
    few: "اقتُرحت {count} حقول من ملف واحد ومن الموقع",
    many: "اقتُرح {count} حقلًا من ملف واحد ومن الموقع",
    other: "اقتُرح {count} حقل من ملف واحد ومن الموقع",
  },
  "Proposed {count} fields from {files} files and the website": {
    zero: "لم يُقترح أي حقل من الملفات ({files}) ومن الموقع",
    one: "اقتُرح حقل واحد من الملفات ({files}) ومن الموقع",
    two: "اقتُرح حقلان من الملفات ({files}) ومن الموقع",
    few: "اقتُرحت {count} حقول من الملفات ({files}) ومن الموقع",
    many: "اقتُرح {count} حقلًا من الملفات ({files}) ومن الموقع",
    other: "اقتُرح {count} حقل من الملفات ({files}) ومن الموقع",
  },
  "Proposed {count} fields from 1 file": {
    zero: "لم يُقترح أي حقل من الملف",
    one: "اقتُرح حقل واحد من ملف واحد",
    two: "اقتُرح حقلان من ملف واحد",
    few: "اقتُرحت {count} حقول من ملف واحد",
    many: "اقتُرح {count} حقلًا من ملف واحد",
    other: "اقتُرح {count} حقل من ملف واحد",
  },
  "Proposed {count} fields from {files} files": {
    zero: "لم يُقترح أي حقل من الملفات ({files})",
    one: "اقتُرح حقل واحد من الملفات ({files})",
    two: "اقتُرح حقلان من الملفات ({files})",
    few: "اقتُرحت {count} حقول من الملفات ({files})",
    many: "اقتُرح {count} حقلًا من الملفات ({files})",
    other: "اقتُرح {count} حقل من الملفات ({files})",
  },
  "Proposed {count} fields from the website": {
    zero: "لم يُقترح أي حقل من الموقع",
    one: "اقتُرح حقل واحد من الموقع",
    two: "اقتُرح حقلان من الموقع",
    few: "اقتُرحت {count} حقول من الموقع",
    many: "اقتُرح {count} حقلًا من الموقع",
    other: "اقتُرح {count} حقل من الموقع",
  },
  "Proposed {count} fields from nothing readable": {
    zero: "لم يُقترح أي حقل: لا مواد يمكن قراءتها",
    one: "اقتُرح حقل واحد دون مواد يمكن قراءتها",
    two: "اقتُرح حقلان دون مواد يمكن قراءتها",
    few: "اقتُرحت {count} حقول دون مواد يمكن قراءتها",
    many: "اقتُرح {count} حقلًا دون مواد يمكن قراءتها",
    other: "اقتُرح {count} حقل دون مواد يمكن قراءتها",
  },
  "{count} files unreadable": {
    one: "ملف واحد غير مقروء",
    two: "ملفان غير مقروءين",
    few: "{count} ملفات غير مقروءة",
    many: "{count} ملفًا غير مقروء",
    other: "{count} ملف غير مقروء",
  },
  "{count} transcripts still coming": {
    one: "نص مفرَّغ واحد لم يصل بعد",
    two: "نصان مفرَّغان لم يصلا بعد",
    few: "{count} نصوص مفرَّغة لم تصل بعد",
    many: "{count} نصًا مفرَّغًا لم تصل بعد",
    other: "{count} نص مفرَّغ لم تصل بعد",
  },
  "{count} questions": {
    one: "سؤال واحد",
    two: "سؤالان",
    few: "{count} أسئلة",
    many: "{count} سؤالًا",
    other: "{count} سؤال",
  },
  "Nothing read yet.": "لم يُقرأ شيء بعد.",
  "Accepted by {name}.": "تم القبول من {name}.",
  "Accepted.": "تم القبول.",
  "Could not read the material: {error}": "تعذّرت قراءة المواد: {error}",
  "Could not read the material: unknown reason": "تعذّرت قراءة المواد لسبب غير معروف",
  "The last proposal was set aside.": "تمت تنحية آخر مقترح.",
  "The proposal appears here when the reading is done.": "يظهر المقترح هنا عند انتهاء القراءة.",
  "Answer the questions, then accept or edit each field.":
    "أجب عن الأسئلة، ثم اقبل كل حقل أو عدّله.",
  "Accept or edit each field.": "اقبل كل حقل أو عدّله.",
  "Add files or a website, then read the material.":
    "أضف ملفات أو موقعًا إلكترونيًا، ثم اطلب قراءة المواد.",
  "Write it, or untick it": "اكتب النص، أو ألغِ التحديد",
  "Add one, or untick it": "أضف عنصرًا، أو ألغِ التحديد",
  "Use colours like #7A4B2A": "اكتب الألوان بصيغة مثل \u2066#7A4B2A\u2069",
  "Kept · {reason}": "تم الاحتفاظ به · {reason}",

  // OnboardingReview
  "from {source}": "من {source}",
  "Now: {text}": "الآن: {text}",
  "Now: none": "الآن: لا شيء",
  "Profile accepted": "تم قبول الملف التعريفي",
  "{count} parts are saved to {client}.": {
    one: "تم حفظ جزء واحد في بيانات {client}.",
    two: "تم حفظ جزأين في بيانات {client}.",
    few: "تم حفظ {count} أجزاء في بيانات {client}.",
    many: "تم حفظ {count} جزءًا في بيانات {client}.",
    other: "تم حفظ {count} جزء في بيانات {client}.",
  },
  "Proposal set aside": "تمت تنحية المقترح",
  "{client} is unchanged.": "لم يتغير شيء في بيانات {client}.",
  "Proposed profile": "الملف التعريفي المقترح",
  "{field}, proposed": "{field}: المقترح",
  "Now {colours}": "الآن {colours}",
  "Now: {display} / {body}": "الآن: {display} / {body}",
  "Now: a logo is set": "الآن: يوجد شعار",
  "Use {fileName} as the logo.": "استخدام {fileName} شعارًا.",
  "In the skill file<span>Accepted with it, below.</span>":
    "في ملف المعرفة<span>تُقبل معه، بالأسفل.</span>",
  "Now: a version is on file": "الآن: توجد نسخة محفوظة",
  "Skill file, proposed": "ملف المعرفة: المقترح",
  "Nothing is ticked.": "لم يُحدَّد شيء.",
  "{count} parts will be accepted.": {
    one: "سيُقبل جزء واحد.",
    two: "سيُقبل جزآن.",
    few: "ستُقبل {count} أجزاء.",
    many: "سيُقبل {count} جزءًا.",
    other: "سيُقبل {count} جزء.",
  },
  Accept: "قبول",

  // VisualStyleEditor, visual-style-model
  "Tajawal (Arabic and Latin)": "Tajawal (عربي ولاتيني)",
  "Visual style saved": "تم حفظ الأسلوب البصري",
  "Character sheet": "بطاقة الأسلوب",
  "What the Visual Director reads before every shot, composed from the tokens below. It updates as you edit.":
    "ما يقرؤه المخرج البصري قبل كل لقطة، مجموعًا من الإعدادات أدناه. تتغير البطاقة مع كل تعديل.",
  "Five colours the renders, gradients and overlays are built from.":
    "خمسة ألوان تُبنى منها الصور والتدرجات والنصوص فوقها.",
  "Mood & light": "الأجواء والإضاءة",
  "The feeling every shot shares, and how it is lit and framed.":
    "الإحساس المشترك بين كل اللقطات، وإضاءتها وتكوينها.",
  Mood: "الأجواء",
  "warm, unhurried, golden, tactile": "دافئ، هادئ، ذهبي، ملموس",
  Lighting: "الإضاءة",
  "Late-afternoon sun through lattice shadows; soft window light indoors":
    "شمس العصر عبر ظلال المشربية، وضوء نافذة ناعم في الداخل",
  "Imagery & lens": "طابع الصور والعدسة",
  "35mm, shallow depth of field. Hands, steam and texture in close-up; people over product. No stock-photo smiles.":
    "عدسة 35mm وخلفية ضبابية. لقطات قريبة للأيدي والبخار والملمس، والناس قبل المنتج. بلا ابتسامات الصور الجاهزة.",
  "Photography style, lens and composition, subjects and recurring characters.":
    "أسلوب التصوير والعدسة والتكوين، والموضوعات والشخصيات المتكررة.",
  Typography: "الخطوط",
  "Brand fonts the renderers ship with; used for overlays and on-image text.":
    "خطوط العلامة المتوفرة في أدوات الإنتاج، وتُستخدم للنصوص على الصور والفيديو.",
  "Display font": "خط العناوين",
  "Body font": "خط النص",
  Guardrails: "الضوابط",
  "What renders must never show, and how overlay text sits on the frame.":
    "ما لا يجوز أن يظهر في الصور، ومكان النص فوق الإطار.",
  "plastic cups, instant coffee jars": "أكواب بلاستيكية، عبوات قهوة سريعة التحضير",
  "Folded into every negative prompt.": "يُضاف إلى قائمة الممنوعات في كل طلب توليد.",
  "Overlay position": "مكان النص فوق الصورة",
  "Scrim behind overlay text": "تظليل خلف النص",
  "A soft shade that keeps text legible on busy frames.":
    "ظل خفيف يُبقي النص مقروءًا فوق الصور المزدحمة.",
  "Save visual style": "حفظ الأسلوب البصري",
  "{label} hex": "{label}: رمز اللون",
  Aa: "Aa",
  "Type##typography": "الخطوط",
  "Light##lighting": "الإضاءة",
  "Never##show": "لا يظهر أبدًا",
  "Use a hex colour: # and six digits, like #C8A165.":
    "اكتب رمز اللون: علامة # ثم ست خانات، مثل \u2066#C8A165\u2069.",

  // ClientAccessTab
  "It no longer opens the review page. Make a new one in the campaign's thread if {client} still needs a link.":
    "لم يعد يفتح صفحة المراجعة. أنشئ رابطًا جديدًا من محادثة الحملة إذا ظل العميل {client} بحاجة إليه.",
  "Approval before publishing": "الموافقة قبل النشر",
  "Decide what a post waits for before it goes into the calendar: the client's own approval, and a manager's approval of its publishing time.":
    "حدد ما ينتظره المنشور قبل دخوله التقويم: موافقة العميل نفسه، وموافقة مدير على موعد النشر.",
  "Wait for the client's approval before scheduling": "انتظار موافقة العميل قبل الجدولة",
  "A post the team approved is scheduled only once the client has approved the same version through their review link. If the post changes after that, the client is asked again. Turning this off lets held posts go ahead.":
    "لا يُجدول المنشور الذي وافق عليه الفريق إلا بعد موافقة العميل على النسخة نفسها عبر رابط المراجعة. إذا تغيّر المنشور بعد ذلك، تُطلب موافقة العميل من جديد. وعند إيقاف هذا الخيار تتابع المنشورات المعلّقة طريقها.",
  "Review links": "روابط المراجعة",
  "Private links that let the client read a campaign's posts and answer them, with no account. Each link belongs to one campaign.":
    "روابط خاصة يقرأ بها العميل منشورات الحملة ويرد عليها دون حساب. كل رابط لحملة واحدة.",
  "No review link has been made for {client}.": "لم يُنشأ أي رابط مراجعة للعميل {client}.",
  "Anyone who has it is shut out at once: it stops opening the review page. This can't be undone; make a new link in the campaign's thread if {client} still needs one.":
    "يتوقف الرابط فورًا عن فتح صفحة المراجعة لكل من لديه نسخة منه. لا يمكن التراجع عن ذلك. أنشئ رابطًا جديدًا من محادثة الحملة إذا ظل العميل {client} بحاجة إليه.",
  "Make a link in the campaign's thread, under Client review:":
    "أنشئ رابطًا من محادثة الحملة، تحت «مراجعة العميل»:",
  "No campaign of {client} has posts to show yet. Once one is in production, its link is made in the campaign's thread.":
    "لا توجد لدى {client} حملة فيها منشورات جاهزة للعرض بعد. عند بدء إنتاج إحداها، يُنشأ رابطها من محادثة الحملة.",
  "A manager or admin makes and ends review links.":
    "إنشاء روابط المراجعة وإلغاؤها من صلاحية المديرين والمشرفين.",
  "The client's newest answer about each post.": "أحدث رد من العميل على كل منشور.",
  "{client} hasn't answered through a review link yet.":
    "لم يصل أي رد من {client} عبر رابط المراجعة بعد.",

  // access-model
  "{count} scheduled posts are now waiting for the client's approval and were taken off the schedule.":
    {
      one: "منشور مجدول واحد ينتظر الآن موافقة العميل، وقد أُزيل من الجدول.",
      two: "منشوران مجدولان ينتظران الآن موافقة العميل، وقد أُزيلا من الجدول.",
      few: "{count} منشورات مجدولة تنتظر الآن موافقة العميل، وقد أُزيلت من الجدول.",
      many: "{count} منشورًا مجدولًا تنتظر الآن موافقة العميل، وقد أُزيلت من الجدول.",
      other: "{count} منشور مجدول تنتظر الآن موافقة العميل، وقد أُزيلت من الجدول.",
    },
  "{client}'s posts now wait for the client's approval":
    "منشورات {client} تنتظر من الآن موافقة العميل",
  "A post the team approves is scheduled once the client approves the same version.":
    "يُجدول المنشور الذي يوافق عليه الفريق بعد موافقة العميل على النسخة نفسها.",
  "{client}'s posts no longer wait for the client": "منشورات {client} لم تعد تنتظر موافقة العميل",
  "Posts held for the client's approval go ahead to the Publisher.":
    "تنتقل المنشورات التي كانت تنتظر موافقة العميل إلى مسؤول النشر.",
  "Approve each publishing time first": "الموافقة على كل موعد نشر أولًا",
  "Once a post's content is approved, the Publisher suggests a time for each platform. With this on, a manager approves each time in the publishing plan before anything is scheduled. With it off, the Publisher's time is scheduled at once.":
    "بعد الموافقة على محتوى المنشور، يقترح مسؤول النشر موعدًا لكل منصة. عند تفعيل هذا الخيار، يوافق مدير على كل موعد في خطة النشر قبل جدولة أي شيء. وعند إيقافه، يُجدول موعد مسؤول النشر فورًا.",
  "{client}'s publishing times now wait for approval": "مواعيد نشر {client} تنتظر الموافقة من الآن",
  "The Publisher's next times show in the publishing plan for a manager to approve.":
    "تظهر المواعيد القادمة من مسؤول النشر في خطة النشر بانتظار موافقة مدير.",
  "{client}'s publishing times are scheduled at once": "مواعيد نشر {client} تُجدول فورًا",
  "The Publisher's new times are scheduled at once. Times already waiting stay in the publishing plan until a manager approves or changes them.":
    "تُجدول المواعيد الجديدة من مسؤول النشر فورًا. أما المواعيد التي تنتظر فتبقى في خطة النشر إلى أن يوافق عليها مدير أو يغيّرها.",

  // ConnectionsTab, connections-model, ContractsTab
  "The Instagram, Facebook and TikTok accounts the Publisher posts through are on the <tab>Accounts tab</tab>. This tab keeps the client's ids at other services.":
    "حسابات إنستغرام وفيسبوك وتيك توك التي ينشر منها مسؤول النشر موجودة في <tab>تبويب الحسابات</tab>. هذا التبويب يحفظ معرّفات العميل لدى الخدمات الأخرى.",
  "Loading connections": "جارٍ تحميل الخدمات المرتبطة",
  "Connections saved": "تم حفظ الخدمات المرتبطة",
  "The ids for {client} are stored.": "المعرّفات محفوظة للعميل {client}.",
  "e.g. {example}": "\u2067مثال: \u2066{example}\u2069\u2069",
  "Ad accounts": "الحسابات الإعلانية",
  "Where a person sets up an approved media plan by hand. A media plan shows these ids under “Apply in this account”; ENMO OS never calls the ad account with them.":
    "هنا تُطبَّق الخطة الإعلانية يدويًا بعد الموافقة عليها. تعرض الخطة هذه المعرّفات تحت «التطبيق في هذا الحساب»، ولا يتصل ENMO OS بالحساب الإعلاني بها أبدًا.",
  "Shown in media plans": "يظهر في الخطط الإعلانية",
  "A media plan for this client names this account":
    "تذكر الخطة الإعلانية لهذا العميل هذا الحساب بالاسم",
  "Reserved for later": "محجوز لوقت لاحق",
  "Not connected yet, and nothing in ENMO OS reads these ids. You can leave them empty and fill them in the day a service is switched on. They are ids, not passwords: never paste a key or a token.":
    "هذه الخدمات غير مربوطة بعد، ولا يقرأ ENMO OS معرّفاتها. يمكنك تركها فارغة وملؤها يوم تُفعَّل الخدمة. هي معرّفات وليست كلمات مرور: لا تلصق هنا مفتاحًا أو رمز وصول.",
  "{count} services keep an id here for later": {
    one: "خدمة واحدة لها هنا مكان لمعرّفها",
    two: "خدمتان لهما هنا مكان لمعرّفيهما",
    few: "{count} خدمات لها هنا مكان لمعرّفاتها",
    many: "{count} خدمة لها هنا مكان لمعرّفاتها",
    other: "{count} خدمة لها هنا مكان لمعرّفاتها",
  },
  "Reserved: nothing uses this yet": "محجوز: لا شيء يستخدمه بعد",
  "The place is ready; nothing uses this id yet": "المكان جاهز، ولا شيء يستخدم هذا المعرّف بعد",
  "Save connections": "حفظ الخدمات المرتبطة",
  "Not a valid id": "المعرّف غير صحيح",
  "Agreements for this client. Draft one, send it by private link, and keep the copy the client accepted.":
    "اتفاقيات هذا العميل. اكتب مسودة، وأرسلها برابط خاص، واحتفظ بالنسخة التي قبلها العميل.",

  // HiggsfieldTour, tour-model
  "Step {step} of {count}": "الخطوة {step} من {count}",
  Skip: "تخطي",
  "Write a brief": "كتابة بريف",
  Next: "التالي",
  "This is test mode, so nothing is posted.": "أنت في وضع التجربة، لذلك لا يُنشر شيء.",
  "Approved posts are published to the client's connected accounts.":
    "تُنشر المنشورات التي تمت الموافقة عليها على حسابات العميل المرتبطة.",
  "Small requests start by themselves. For bigger ones the Manager shows a plan first, and nothing is made until you press Start making it.":
    "الطلبات الصغيرة تبدأ وحدها. أما الأكبر فيعرض المدير خطتها أولًا، ولا يبدأ التنفيذ حتى تضغط «بدء التنفيذ».",
  "Small requests start by themselves. For bigger ones the Manager shows a plan first, and a manager on your team starts it.":
    "الطلبات الصغيرة تبدأ وحدها. أما الأكبر فيعرض المدير خطتها أولًا، ثم يبدأ تنفيذها أحد المديرين في فريقك.",
  "Visuals now come from Higgsfield": "الصور الآن من Higgsfield",
  "Every image the Visual Director plans is generated by Higgsfield, in your client's style.":
    "كل صورة يخطط لها المخرج البصري يولّدها Higgsfield بأسلوب عميلك.",
  "Say what you want": "كتابة الطلب",
  'In Brief, choose who it is for and say what you want in your own words, for example "An Instagram post for our new iced coffee". Then press Send.':
    "في البريف، اختر العميل واكتب ما تريده بكلماتك، مثل «منشور إنستغرام لقهوتنا المثلجة الجديدة». ثم اضغط «إرسال».",
  "Bigger jobs start with a plan": "الأعمال الأكبر تبدأ بخطة",
  "The team makes it": "التنفيذ على الفريق",
  "The Manager tells you when it is ready. You don't need to watch.":
    "يخبرك المدير عندما يجهز العمل. لا حاجة إلى المتابعة لحظة بلحظة.",
  "Approve it": "الموافقة على النتيجة",
  "Open the post, then approve it or ask for changes. Everything the team makes stays in EnmoLab.":
    "افتح المنشور، ثم وافق عليه أو اطلب تعديلات. كل ما ينتجه الفريق يبقى في إنمو لاب.",

  // BrandKitPanel
  "Reading the website": "جارٍ قراءة الموقع",
  "The proposal appears here in a minute or two.": "يظهر المقترح هنا خلال دقيقة أو دقيقتين.",
  "Brand kit from the website": "حزمة الهوية من الموقع",
  "Reads the client’s public website and proposes a logo, colours, fonts, a voice summary and a first skill file. You choose what to keep, and nothing changes until you apply it.":
    "يُقرأ موقع العميل ويُقترح منه شعار وألوان وخطوط وملخص للنبرة ومسودة أولى لملف المعرفة. أنت تختار ما يبقى، ولا يتغير شيء حتى تطبّقه.",
  "Website address": "عنوان الموقع",
  "Reading the site": "جارٍ قراءة الموقع",
  "Read the website": "قراءة الموقع",
  "Loading brand kit scans": "جارٍ تحميل قراءات الموقع",
  "Reading the site and writing a proposal. This usually takes under a minute.":
    "جارٍ قراءة الموقع وكتابة المقترح. يستغرق ذلك عادةً أقل من دقيقة.",
  "Earlier scans": "قراءات سابقة",

  // BrandKitReview
  "“{title}”": "«{title}»",
  "{colours} colours, {fonts} fonts and {logos} logo candidates found. Tick what to apply and edit it first if you like. What {client} already has is kept unless you tick it. Nothing changes until you press Apply.":
    "ما وُجد في الموقع: ألوان ({colours}) وخطوط ({fonts}) وشعارات محتملة ({logos}). حدد ما تريد تطبيقه، وعدّله قبل ذلك إن شئت. ما لدى {client} الآن يبقى كما هو ما لم تحدد بديله. لا يتغير شيء حتى تضغط «تطبيق».",
  "Brand kit applied": "تم تطبيق حزمة الهوية",
  "Read from {url}": "المصدر: {url}",
  "Set {client}'s website to {url}": "تعيين \u2066{url}\u2069 موقعًا إلكترونيًا للعميل {client}",
  "No logo candidates were found on the site.": "لم يُعثر في الموقع على صورة تصلح شعارًا.",
  "Use one of these as the client's logo": "استخدام إحدى هذه الصور شعارًا للعميل",
  "Logo candidate": "شعار محتمل",
  "Colours found on the site": "الألوان الموجودة في الموقع",
  "Used {count} times in the site's CSS": {
    one: "استُخدم مرة واحدة في CSS الموقع",
    two: "استُخدم مرتين في CSS الموقع",
    few: "استُخدم {count} مرات في CSS الموقع",
    many: "استُخدم {count} مرة في CSS الموقع",
    other: "استُخدم {count} مرة في CSS الموقع",
  },
  "No colours were found on the site.": "لم يُعثر على ألوان في الموقع.",
  "(guessed from the questionnaire)": "(تخمين من الاستبيان)",
  Fonts: "الخطوط",
  "No fonts were found on the site.": "لم يُعثر على خطوط في الموقع.",
  "On the site: {fonts}.": "في الموقع: {fonts}.",
  "{font} (not one we ship)": "{font} (غير متوفر لدينا)",
  "Replace the brand voice with this summary": "استبدال نبرة العلامة بهذا الملخص",
  "Replaces: the voice guide on file": "يحل محل: دليل النبرة المحفوظ",
  "Keep current: the voice guide on file": "إبقاء الحالي: دليل النبرة المحفوظ",
  "Brand voice summary": "ملخص نبرة العلامة",
  "Save this as the next version of the skill file": "حفظ هذا كنسخة تالية من ملف المعرفة",
  "The client has no skill file yet.": "ليس للعميل ملف معرفة بعد.",
  "It becomes the newest version. The current one stays in the list of earlier versions.":
    "يصبح أحدث نسخة، وتبقى النسخة الحالية في قائمة النسخ السابقة.",
  "Keep current: the skill file stays as it is unless you tick this.":
    "إبقاء الحالي: يبقى ملف المعرفة كما هو ما لم تحدد هذا الخيار.",
  "Skill file draft": "مسودة ملف المعرفة",
  "{count} parts will be applied.": {
    one: "سيُطبَّق جزء واحد.",
    two: "سيُطبَّق جزآن.",
    few: "ستُطبَّق {count} أجزاء.",
    many: "سيُطبَّق {count} جزءًا.",
    other: "سيُطبَّق {count} جزء.",
  },
  "Set this aside": "تنحية المقترح",
  "On the page": "في الصفحة",
  "App icon": "أيقونة التطبيق",
  "Site icon": "أيقونة الموقع",
  "Share picture": "صورة المشاركة",

  // SkillFileEditor
  "Loading the skill file": "جارٍ تحميل ملف المعرفة",
  "Skill file saved": "تم حفظ ملف المعرفة",
  "Version {version} is what the agents read now.": "يقرأ الوكلاء الآن النسخة {version}.",
  "What every agent reads about {client} before it writes: what the business does, who it serves, how it sounds, what to say and what to avoid. Plain Markdown. Each save makes a new version, and earlier ones stay in the list below.":
    "ما يقرؤه كل الوكلاء عن {client} قبل الكتابة: ماذا يقدم، ولمن، وكيف يتحدث، وما يُقال وما يُتجنب. النص بصيغة Markdown بسيطة. كل حفظ ينشئ نسخة جديدة، وتبقى النسخ السابقة في القائمة أدناه.",
  "No skill file yet. Write one, or read the website below to get a first draft.":
    "لا يوجد ملف معرفة بعد. اكتبه بنفسك، أو اقرأ الموقع بالأسفل للحصول على مسودة أولى.",
  "Version {version} ({by}) was saved while you were editing. Saving is refused until you load it, which replaces your changes.":
    "حُفظت النسخة {version} ({by}) أثناء تعديلك. لا يمكن الحفظ قبل تحميلها، وتحميلها يستبدل تعديلاتك.",
  "Load version {version}": "تحميل النسخة {version}",
  "Start from the usual sections": "البدء بالأقسام المعتادة",
  "What changed (optional)": "ما الذي تغيّر (اختياري)",
  "Added the opening hours": "إضافة ساعات العمل",

  // SkillHistory
  "Version restored": "تمت استعادة النسخة",
  "It is saved as version {version}.": "حُفظت باسم النسخة {version}.",
  "Earlier versions": "النسخ السابقة",
  "Nothing is overwritten. Restoring an older version saves it again as the newest one.":
    "لا يُمحى شيء. عند استعادة نسخة أقدم تُحفظ من جديد كأحدث نسخة.",
  View: "عرض",
  "This version is empty.": "هذه النسخة فارغة.",
  "Loading this version": "جارٍ تحميل هذه النسخة",
  "Restore this version": "استعادة هذه النسخة",

  // profile-model
  Secondary: "الثانوي",
  Accent: "التمييز",
  Background: "الخلفية",
  "Primary colour": "اللون الأساسي",
  "Secondary colour": "اللون الثانوي",
  "Accent colour": "لون التمييز",
  "Background colour": "لون الخلفية",
  Headlines: "العناوين",
  "Body text": "النص الأساسي",
  "Headlines font": "خط العناوين",
  "Body text font": "خط النص الأساسي",
  "JetBrains Mono": "JetBrains Mono (ثابت العرض)",
  "Waiting to start": "بانتظار البدء",
  "Ready to review": "جاهز للمراجعة",
  "Could not read the site": "تعذّرت قراءة الموقع",
  "Reading {site} for a logo, colours and fonts. The proposal appears on the Profile tab.":
    "جارٍ قراءة {site} بحثًا عن الشعار والألوان والخطوط. يظهر المقترح في تبويب «الملف التعريفي».",
  "A brand kit from {site} is ready to review on the Profile tab. Nothing changes until you apply it.":
    "حزمة هوية من {site} جاهزة للمراجعة في تبويب «الملف التعريفي». لا يتغير شيء حتى تطبّقها.",
  Replaces: "يحل محل",
  "Keep current": "إبقاء الحالي",
  "Pick a logo": "اختر شعارًا",
  "Use a colour like #7A4B2A": "اكتب اللون بصيغة مثل \u2066#7A4B2A\u2069",
  "Write the voice, or untick it": "اكتب النبرة، أو ألغِ التحديد",
  "Keep it under {max} characters": "اجعل النص أقل من {max} حرف",
  "Write the skill file, or untick it": "اكتب ملف المعرفة، أو ألغِ التحديد",
  "Edited by hand": "تعديل يدوي",
  "The Analyst": "المحلل",
  "Website scan": "قراءة الموقع",
};

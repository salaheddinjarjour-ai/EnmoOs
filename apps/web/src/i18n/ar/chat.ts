import type { Dictionary } from "../index";

/** The Brief and its conversations, a campaign's page, the agents' activity, Brainstorm and logos. */
export const chat: Dictionary = {
  // ── Counting what a plan makes (chat/plan-model.ts, chat/BriefCard.tsx) ──
  "{count} reels": {
    one: "ريل واحد",
    two: "ريلان",
    few: "{count} ريلات",
    many: "{count} ريلًا",
    other: "{count} ريل",
  },
  "{count} TikTok videos": {
    one: "فيديو واحد لتيك توك",
    two: "فيديوهان لتيك توك",
    few: "{count} فيديوهات لتيك توك",
    other: "{count} فيديو لتيك توك",
  },
  "{count} TikToks": {
    one: "فيديو واحد لتيك توك",
    two: "فيديوهان لتيك توك",
    few: "{count} فيديوهات لتيك توك",
    other: "{count} فيديو لتيك توك",
  },
  "{count} carousels": {
    one: "كاروسيل واحد",
    two: "كاروسيلان",
    few: "{count} كاروسيلات",
    many: "{count} كاروسيلًا",
    other: "{count} كاروسيل",
  },
  "{count} static posts": {
    one: "منشور ثابت واحد",
    two: "منشوران ثابتان",
    few: "{count} منشورات ثابتة",
    many: "{count} منشورًا ثابتًا",
    other: "{count} منشور ثابت",
  },
  "{count} statics": {
    one: "منشور ثابت واحد",
    two: "منشوران ثابتان",
    few: "{count} منشورات ثابتة",
    many: "{count} منشورًا ثابتًا",
    other: "{count} منشور ثابت",
  },
  "{count} stories": {
    one: "ستوري واحدة",
    other: "{count} ستوري",
  },
  "{count} videos": {
    one: "فيديو واحد",
    two: "فيديوهان",
    few: "{count} فيديوهات",
    other: "{count} فيديو",
  },
  "{count} posts planned as video": {
    one: "منشور واحد مخطَّط كفيديو",
    two: "منشوران مخطَّطان كفيديو",
    few: "{count} منشورات مخطَّطة كفيديو",
    many: "{count} منشورًا مخطَّطًا كفيديو",
    other: "{count} منشور مخطَّط كفيديو",
  },
  "{count} image posts": {
    one: "منشور واحد بالصور",
    two: "منشوران بالصور",
    few: "{count} منشورات بالصور",
    many: "{count} منشورًا بالصور",
    other: "{count} منشور بالصور",
  },
  "{count} posts: {mix}, with captions written for each platform and every visual cut to the formats it runs in.":
    {
      one: "منشور واحد: {mix}، مع كابشن مكتوب لكل منصة وصور وفيديو بالمقاسات التي تُنشر بها.",
      two: "منشوران: {mix}، مع كابشن مكتوب لكل منصة وصور وفيديو بالمقاسات التي تُنشر بها.",
      few: "{count} منشورات: {mix}، مع كابشن مكتوب لكل منصة وصور وفيديو بالمقاسات التي تُنشر بها.",
      many: "{count} منشورًا: {mix}، مع كابشن مكتوب لكل منصة وصور وفيديو بالمقاسات التي تُنشر بها.",
      other: "{count} منشور: {mix}، مع كابشن مكتوب لكل منصة وصور وفيديو بالمقاسات التي تُنشر بها.",
    },
  "Week of {day}": "أسبوع {day}",

  // ── A plan's status (chat/plan-model.ts) ──
  "Awaiting approval": "بانتظار الموافقة",
  Completed: "مكتملة",
  Superseded: "حلّت محلها نسخة أحدث",
  "Rejected##plan": "مرفوضة",
  "proposed##plan": "بانتظار الموافقة",
  "approved##plan": "تمت الموافقة",
  "completed##plan": "مكتملة",
  "superseded##plan": "حلّت محلها نسخة أحدث",
  "rejected##plan": "مرفوضة",

  // ── The plan card (chat/PlanCard.tsx) ──
  "Plan v{version}": "الخطة، النسخة {version}",
  "You asked": "طلبك",
  "{count} planned posts": {
    one: "منشور واحد مخطَّط",
    two: "منشوران مخطَّطان",
    few: "{count} منشورات مخطَّطة",
    many: "{count} منشورًا مخطَّطًا",
    other: "{count} منشور مخطَّط",
  },
  "Planned posts": "المنشورات المخطَّطة",
  "Started right away: it's a small request.": "بدأ العمل مباشرةً لأن الطلب صغير.",
  "Approved by {approvedBy} · {dateTime}": "تمت الموافقة من {approvedBy} · {dateTime}",
  "Approved by {approvedBy}": "تمت الموافقة من {approvedBy}",
  "Plan checklist": "عناصر الخطة",
  "Expected output": "ما ستحصل عليه",
  "Posting timeline": "مواعيد النشر",
  "{week} · {count} posts": {
    one: "{week} · منشور واحد",
    two: "{week} · منشوران",
    few: "{week} · {count} منشورات",
    many: "{week} · {count} منشورًا",
    other: "{week} · {count} منشور",
  },
  "Not approved": "لم تتم الموافقة",
  "Production started when this plan was approved.": "بدأ الإنتاج عند الموافقة على هذه الخطة.",
  "Nothing is made until this is started. Start it below, or ask for changes.":
    "لا يُنتَج أي شيء قبل بدء التنفيذ. ابدأه من الأسفل أو اطلب تعديلات.",
  "This plan was set aside without being approved.": "نُحّيت هذه الخطة جانبًا دون الموافقة عليها.",

  // ── The estimate and the decision (chat/plan-parts.tsx) ──
  "{calls} calls · {input} in · {output} out · {price}":
    "طلبات النموذج: {calls} · توكن الإدخال: {input} · توكن الإخراج: {output} · {price}",
  "Today's token budget with this plan": "حصة التوكن لليوم مع هذه الخطة",
  "<b>Over today's remaining budget.</b> This plan needs about {needed} tokens and {left} are left of {cap}. Work past the cap waits for the reset at {time} UTC.":
    "<b>أكثر من المتبقي من حصة اليوم.</b> تحتاج هذه الخطة إلى نحو {needed} توكن، والمتبقي {left} من أصل {cap}. ما يزيد على الحصة ينتظر تجددها الساعة {time} بتوقيت UTC.",
  "About {needed} of the {left} tokens left today ({cap} daily cap).":
    "نحو {needed} من {left} توكن متبقية اليوم (الحصة اليومية {cap}).",
  "Plan approved": "تمت الموافقة على الخطة",
  "Work has started. Your posts show up here when they are ready.":
    "بدأ العمل. تظهر منشوراتك هنا عندما تصبح جاهزة.",
  "Sent to the Manager": "تم الإرسال إلى المدير",
  "A new version of the plan is on its way.": "نسخة جديدة من الخطة قيد الإعداد.",
  "What should change in the plan?": "ما الذي يجب تعديله في الخطة؟",
  "Swap two carousels for reels and keep everything inside the first two weeks.":
    "حوّل كاروسيلين إلى ريلين، واجعل كل شيء ضمن أول أسبوعين.",
  "Sent to the Manager exactly as you write it.": "يصل إلى المدير كما تكتبه تمامًا.",
  "Send to the Manager": "إرسال إلى المدير",
  "Start making it": "بدء التنفيذ",
  "This starts the work and uses your AI credits.":
    "يبدأ العمل بذلك ويُستهلك من رصيد الذكاء الاصطناعي.",
  "Ask a manager on your team to start this.": "اطلب من أحد المديرين في فريقك بدء التنفيذ.",

  // ── The brief, read back (chat/BriefCard.tsx) ──
  "Details and what we assumed": "التفاصيل وما افترضناه",
  Focus: "المنتج المقصود",
  Audience: "الجمهور",
  Cadence: "وتيرة النشر",
  "Main points": "النقاط الرئيسية",
  Constraints: "القيود",
  "What we assumed": "ما افترضناه",

  // ── The Brief's first page (chat/BriefScreen.tsx) ──
  "Say what you want for {client} in your own words. Nothing goes out until you approve it.":
    "اكتب بكلماتك ما تريده للعميل {client}. لا يُنشر شيء قبل موافقتك.",
  "Say what you want in your own words. Nothing goes out until you approve it.":
    "اكتب ما تريده بكلماتك. لا يُنشر شيء قبل موافقتك.",
  "Loading the Brief": "جارٍ تحميل البريف",
  "{count} posts are waiting for you to approve": {
    one: "منشور واحد بانتظار موافقتك",
    two: "منشوران بانتظار موافقتك",
    few: "{count} منشورات بانتظار موافقتك",
    many: "{count} منشورًا بانتظار موافقتك",
    other: "{count} منشور بانتظار موافقتك",
  },
  "Start a conversation for {client}": "بدء محادثة للعميل {client}",
  "{client} is still being set up. Open its project first, then start a conversation.":
    "إعداد {client} لم يكتمل بعد. افتح مشروعه أولًا، ثم ابدأ محادثة.",
  "Your account can look at work here, but can't start something new.":
    "يتيح لك حسابك الاطلاع على العمل هنا، لا بدء عمل جديد.",
  "Every conversation belongs to a client. Create a client project first, then come back and say what you want.":
    "كل محادثة تخص عميلًا. أنشئ مشروعًا لعميل أولًا، ثم عد إلى هنا واكتب ما تريده.",
  "Every conversation belongs to one client. Choose who this one is for, here or in the bar at the top.":
    "كل محادثة تخص عميلًا واحدًا. اختر عميل هذه المحادثة هنا أو من الشريط في الأعلى.",
  "Create a new client project": "إنشاء مشروع لعميل جديد",
  "We make images, social posts, videos, ads and <link>logo ideas</link>. Websites aren't built here: contact the ENMO team for those.":
    "ننتج هنا الصور ومنشورات التواصل الاجتماعي والفيديوهات والإعلانات و<link>أفكار الشعار</link>. أما المواقع فلا تُبنى هنا: تواصل بشأنها مع فريق ENMO.",
  "Have your own video to cut into short posts? Add it in <link>EnmoLab</link>.":
    "لديك فيديو تريد تقطيعه إلى منشورات قصيرة؟ أضفه في <link>إنمو لاب</link>.",
  "Loading campaigns": "جارٍ تحميل الحملات",
  "Choose a client above and say what you want. Campaigns show up here.":
    "اختر عميلًا من الأعلى واكتب ما تريده. تظهر الحملات هنا.",
  "Campaigns, by client": "الحملات حسب العميل",
  "{count} posts · plan v{version} {status} · {time}": {
    one: "منشور واحد · الخطة (النسخة {version}): {status} · {time}",
    two: "منشوران · الخطة (النسخة {version}): {status} · {time}",
    few: "{count} منشورات · الخطة (النسخة {version}): {status} · {time}",
    many: "{count} منشورًا · الخطة (النسخة {version}): {status} · {time}",
    other: "{count} منشور · الخطة (النسخة {version}): {status} · {time}",
  },
  "{count} posts · {time}": {
    one: "منشور واحد · {time}",
    two: "منشوران · {time}",
    few: "{count} منشورات · {time}",
    many: "{count} منشورًا · {time}",
    other: "{count} منشور · {time}",
  },
  "Briefing · plan v{version} {status} · {time}":
    "قيد كتابة البريف · الخطة (النسخة {version}): {status} · {time}",
  "Briefing · {time}": "قيد كتابة البريف · {time}",

  // ── Starting a conversation (chat/NewConversation.tsx, chat/conversation-model.ts) ──
  "What do you need?": "ماذا تحتاج؟",
  "Ways to start": "طرق البدء",
  "✓ Chosen": "✓ تم الاختيار",
  "You wrote: “{message}”": "كتبت: «{message}»",
  "Nothing has been made yet.": "لم يُنتَج أي شيء بعد.",
  Quick: "سريعة",
  "Make an image": "إنشاء صورة",
  "Starts right away": "يبدأ العمل مباشرةً",
  "Plan a campaign": "تخطيط حملة",
  "A plan comes first, and you approve every post": "خطة أولًا، ثم توافق على كل منشور",
  "Ask about this client": "سؤال عن هذا العميل",
  "Answers say where they come from": "كل إجابة تذكر مصدرها",
  "Plan a campaign about ": "خطّط لحملة عن ",
  "Your next message makes one image right away. Press the button again to let your words decide.":
    "رسالتك التالية تُنشئ صورة واحدة مباشرةً. اضغط الزر مرة أخرى ليتحدد ذلك من كلامك.",
  "Your next message starts a campaign: a plan comes first, and no post goes out before you approve it. Press the button again to let your words decide.":
    "رسالتك التالية تبدأ حملة: تُكتب خطة أولًا، ولا يُنشر أي منشور قبل موافقتك عليه. اضغط الزر مرة أخرى ليتحدد ذلك من كلامك.",
  "Your next message is answered as a question: nothing is made. Press the button again to let your words decide.":
    "رسالتك التالية تُعامَل كسؤال ويأتيك جوابه دون إنتاج أي شيء. اضغط الزر مرة أخرى ليتحدد ذلك من كلامك.",
  "Or just type: your words decide. If they could mean either an image or a campaign, you are asked one question first.":
    "أو اكتب مباشرةً وسيُفهم المطلوب من كلامك. إذا احتمل صورة أو حملة، يُطرح عليك سؤال واحد أولًا.",
  "Describe the picture. For example: a latte on a marble table, warm morning light.":
    "صف الصورة. مثلًا: كوب لاتيه على طاولة رخام في ضوء صباحي دافئ.",
  "Say what the campaign for {clientName} is about. For example: four Instagram posts about the new menu, next week.":
    "اكتب موضوع الحملة للعميل {clientName}. مثلًا: أربعة منشورات على إنستغرام عن القائمة الجديدة، الأسبوع القادم.",
  "Ask anything about {clientName}. For example: what is their tone of voice?":
    "اسأل ما تشاء عن {clientName}. مثلًا: ما نبرة العلامة؟",
  "What should we do for {clientName}? For example: make a picture of our iced coffee, or plan a campaign about the new menu.":
    "ما المطلوب للعميل {clientName}؟ مثلًا: صورة للقهوة المثلّجة، أو حملة عن القائمة الجديدة.",

  // ── The list of conversations (chat/ConversationRail.tsx) ──
  Conversations: "المحادثات",
  "Conversations ({count})": "المحادثات ({count})",
  "Loading conversations": "جارٍ تحميل المحادثات",
  "This conversation has no client yet, so there is no list to show.":
    "لم يُحدَّد عميل لهذه المحادثة بعد، لذلك لا توجد قائمة لعرضها.",
  "A client's conversations are listed here once one is chosen.":
    "تظهر هنا محادثات العميل بعد اختياره.",
  "No conversations yet.": "لا توجد محادثات بعد.",

  // ── A quick conversation (chat/QuickThread.tsx, chat/QuickMessages.tsx) ──
  "Loading the conversation": "جارٍ تحميل المحادثة",
  "This conversation doesn't exist.": "هذه المحادثة غير موجودة.",
  "← New conversation": "→ محادثة جديدة",
  "Quick conversation": "محادثة سريعة",
  "Started {time}": "بدأت {time}",
  "Changing version {version}": "تعديل النسخة {version}",
  "Stop changing version {version}": "التوقف عن تعديل النسخة {version}",
  "Your account can read this conversation, but can't write in it.":
    "يتيح لك حسابك قراءة هذه المحادثة، لا الكتابة فيها.",
  "Say what to change in version {version}…": "اكتب ما تريد تعديله في النسخة {version}…",
  "Ask for a change, or start another request…": "اطلب تعديلًا أو ابدأ طلبًا آخر…",
  "Thinking…": "جارٍ التفكير…",
  "No answer came. Ask again.": "لم يصل رد. اطرح سؤالك مرة أخرى.",
  "Open the campaign": "فتح الحملة",
  "Not made##picture": "لم تُنتَج الصورة",
  "This is a test picture drawn by the test server, not a real render.":
    "هذه صورة تجريبية من خادم التجربة، وليست صورة حقيقية.",
  "Request a change": "طلب تعديل",
  "Chosen: {chosen}": "الاختيار: {chosen}",
  "Your account can read this, but can't answer it.": "يتيح لك حسابك قراءة السؤال، لا الإجابة عنه.",
  "Picture, version {version}": "صورة، النسخة {version}",
  "Not from this client's profile": "ليست من ملف هذا العميل",
  "From: {basis}": "المصدر: {basis}",

  // ── A campaign's page and its chat (chat/CampaignThread.tsx, chat/MessageList.tsx) ──
  "Loading the campaign": "جارٍ تحميل الحملة",
  "This campaign doesn't exist.": "هذه الحملة غير موجودة.",
  "Back to Brief": "العودة إلى البريف",
  "Loading the thread": "جارٍ تحميل المحادثة",
  "Conversation section": "قسم المحادثة",
  "{count} messages": {
    one: "رسالة واحدة",
    two: "رسالتان",
    few: "{count} رسائل",
    other: "{count} رسالة",
  },
  "Manager is drafting the plan…": "المدير يعدّ الخطة…",
  "Manager is thinking…": "المدير يفكّر…",
  "See what happened in the Manager's activity": "معرفة ما حدث من نشاط المدير",
  "See what happened": "معرفة ما حدث",
  "See what it's thinking →": "متابعة تفكيره ←",
  "Show what the Manager is thinking": "عرض ما يفكّر فيه المدير",

  // ── The message boxes (chat/Composer.tsx, chat/MessageField.tsx, chat/thread-model.ts) ──
  "Message the Manager": "رسالة إلى المدير",
  "Your role can read this thread but not post to it.":
    "يتيح لك دورك قراءة هذه المحادثة، لا الكتابة فيها.",
  "Enter to send · Shift+Enter for a new line": "Enter للإرسال · Shift+Enter لسطر جديد",
  "This campaign is archived.": "هذه الحملة مؤرشفة.",
  "The Manager is thinking…": "المدير يفكّر…",
  "Answer the Manager, or add to the brief…": "أجب المدير أو أضف إلى البريف…",
  "Tell the Manager what to change in the plan…": "اكتب للمدير ما تريد تعديله في الخطة…",
  "Tell the Manager what to adjust…": "اكتب للمدير ما يجب تعديله…",
  "Ask the Manager, or tell it what to change…": "اسأل المدير أو اكتب له ما تريد تعديله…",

  // ── Help with writing a request (chat/request-model.ts, MessageField.tsx, NewConversation.tsx) ──
  "Improve the request": "تحسين الطلب",
  "Improving…": "جارٍ التحسين…",
  "This is a clearer version. Read it and change what you like, then send.":
    "هذه صيغة أوضح لطلبك. اقرأها وعدّل ما تريد، ثم أرسلها.",
  "Back to my words": "العودة إلى نصي",
  "It would help to add. Press one to answer it:": "ما يفيد إضافته. اضغط على سؤال للإجابة عنه:",
  "Lines you leave empty aren't sent.": "الأسطر الفارغة لا تُرسل.",
  "Not sure how to put it? Fill in a ready request:": "لا تعرف كيف تكتب الطلب؟ املأ طلبًا جاهزًا:",
  "The goal": "الهدف",
  "What must appear": "ما يجب أن يظهر",
  "How it ends": "الخاتمة",
  "Where and when it is posted": "المنصة والموعد",
  "A reel": "ريل",
  "A reel about": "ريل عن",
  "Post##request-kind": "منشور",
  "A post": "منشور",
  "A post about": "منشور عن",
  "A carousel": "كاروسيل",
  "A carousel about": "كاروسيل عن",
  "What each slide says": "محتوى كل شريحة",
  "A story": "ستوري",
  "A story about": "ستوري عن",
  "Picture##request-kind": "صورة",
  "A picture": "صورة",
  "A picture of": "صورة فيها",
  "The place": "المكان",
  "The light and mood": "الإضاءة والأجواء",
  "The shape (square, vertical)": "الشكل (مربع أو طولي)",
  "A week of posts": "منشورات أسبوع",
  "A week of posts about": "منشورات أسبوع عن",
  "How many, and on which platforms": "العدد والمنصات",
  "Starts on": "تاريخ البداية",
  "Language of the posts": "لغة المنشورات",
  "Language: the client's usual": "اللغة: المعتادة للعميل",
  "Egyptian Arabic": "العامية المصرية",
  "Levantine Arabic": "العامية الشامية",
  "Gulf Arabic": "العامية الخليجية",
  "Modern Standard Arabic": "العربية الفصحى",
  "English##language": "الإنجليزية",
  "What I understood:": "ما فهمته:",

  // ── The Manager's one question (chat/ClarifyCard.tsx, chat/thread-model.ts) ──
  Dates: "التواريخ",
  "Post count": "عدد المنشورات",
  "Post mix": "أنواع المنشورات",
  "Product focus": "المنتج المقصود",
  "Clarifying question": "سؤال للتوضيح",
  "Missing from the brief": "ما ينقص البريف",
  "Everything the Manager asked, in one reply…": "كل ما سأل عنه المدير في رد واحد…",
  "Send answer": "إرسال الإجابة",
  Answered: "تمت الإجابة",

  // ── The team's work in the chat (chat/thread-model.ts, chat/ProgressFeed.tsx) ──
  "The team made another pass": "أجرى الفريق جولة عمل أخرى",
  "The team is working on it · {done} of {total} steps done":
    "الفريق يعمل على الطلب · الخطوات المكتملة: {done} من {total}",
  "The team is done · {total} steps": "أنهى الفريق العمل · عدد الخطوات: {total}",
  "The team stopped on a problem · {done} of {total} steps done":
    "توقف الفريق عند مشكلة · الخطوات المكتملة: {done} من {total}",
  "The team is about to start": "الفريق على وشك البدء",
  "{agent} ✓ {done}/{total}": "{agent}: ✓ {done}/{total}",
  "{agent} {activity} {done}/{total}…": "{agent}: {activity} {done}/{total}…",
  "{agent} {activity} {done}/{total} · {escalated} escalated…":
    "{agent}: {activity} {done}/{total} · بحاجة إلى تدخّل: {escalated}…",
  "{agent} {done}/{total} · {escalated} escalated":
    "{agent}: {done}/{total} · بحاجة إلى تدخّل: {escalated}",
  "{agent} queued {done}/{total}": "{agent}: في الانتظار {done}/{total}",
  "{agent} {done}/{total}": "{agent}: {done}/{total}",
  "Live progress": "التقدم لحظة بلحظة",
  "Queued…": "في الانتظار…",
  "Click an agent to watch": "اضغط على وكيل لمتابعة عمله",
  "needs a human": "بحاجة إلى شخص",
  "{agent}: {done} of {total} done, {state}": "{agent}: اكتمل {done} من {total}، {state}",
  "{agent}: {done} of {total} done, {state}. Show what it's doing":
    "{agent}: اكتمل {done} من {total}، {state}. عرض ما يعمل عليه",
  "draft, work on it has stopped and needs a person": "مسودة، توقف العمل عليها وهي بحاجة إلى شخص",
  "draft, the visuals are on the way": "مسودة، الصور والفيديو قيد الإنتاج",
  "draft, being finished": "مسودة، في اللمسات الأخيرة",
  "Drafts so far": "المسودات حتى الآن",
  "Contract and media plan": "العقد والخطة الإعلانية",
  "Posts for approval": "منشورات بانتظار الموافقة",
  "Revised further down": "نسختها المعدَّلة في الأسفل",
  "Revised posts": "منشورات معدَّلة",

  // ── Approve all (chat/ApproveAllBar.tsx) ──
  "Approve all failed": "تعذّرت الموافقة على الكل",
  "Approve all": "الموافقة على الكل",
  "{count} posts are waiting for your approval.<span>One click approves them all.</span>": {
    one: "منشور واحد بانتظار موافقتك.<span>ضغطة واحدة تكفي للموافقة عليه.</span>",
    two: "منشوران بانتظار موافقتك.<span>ضغطة واحدة تكفي للموافقة عليهما.</span>",
    few: "{count} منشورات بانتظار موافقتك.<span>ضغطة واحدة تكفي للموافقة عليها كلها.</span>",
    many: "{count} منشورًا بانتظار موافقتك.<span>ضغطة واحدة تكفي للموافقة عليها كلها.</span>",
    other: "{count} منشور بانتظار موافقتك.<span>ضغطة واحدة تكفي للموافقة عليها كلها.</span>",
  },

  // ── A campaign's status (chat/CampaignStatusBadge.tsx) ──
  "In production": "قيد الإنتاج",
  "Active##campaign": "نشطة",
  "Archived##campaign": "مؤرشفة",

  // ── A step that needs a person (chat/EscalationCard.tsx) ──
  "Output kept failing its contract": "تكرّر ورود الرد بغير الشكل المطلوب",
  "The model refused": "رفض النموذج تنفيذ الطلب",
  "The answer kept running out of room": "تكرّر انقطاع الرد قبل اكتماله",
  "Takes stayed weak after every regeneration": "بقيت المحاولات ضعيفة رغم إعادة توليدها",
  "The visual provider refused the render": "رفضت خدمة الصور والفيديو توليد اللقطة",
  "The render failed": "تعذّر توليد اللقطة",
  "pending##task": "لم تبدأ بعد",
  "queued##task": "في الانتظار",
  "running##task": "قيد التنفيذ",
  "waiting##task": "بانتظار التوليد",
  "succeeded##task": "اكتملت",
  "escalated##task": "بحاجة إلى تدخّل",
  "failed##task": "تعذّر تنفيذها",
  "blocked_budget##task": "بانتظار تجدد الحصة اليومية",
  "cancelled##task": "ملغاة",
  "the campaign": "الحملة",
  "{agent} is retrying {subject}": "{agent} يعيد العمل على {subject}",
  "Fresh attempts, same brief.": "محاولات جديدة بالبريف نفسه.",
  "Kept the best takes for {subject}": "تم الاحتفاظ بأفضل المحاولات: {subject}",
  "The post moves on to QA.": "ينتقل المنشور إلى فحص الجودة.",
  "Escalation: {agent} on {subject}": "بحاجة إلى تدخّل: {agent}، {subject}",
  "{subject} needs you": "{subject} بحاجة إليك",
  "(root)": "(الرد كله)",
  "Accept best take": "قبول أفضل محاولة",
  Retry: "إعادة المحاولة",
  "Keep each shot's best-scored take, or run the shots again.":
    "احتفظ بالمحاولة الأعلى تقييمًا لكل لقطة، أو أعد تنفيذ اللقطات.",
  "Runs the task again with fresh attempts.": "تُنفَّذ الخطوة من جديد بمحاولات جديدة.",
  "A Manager or Admin can accept the best take or retry it.":
    "يمكن لمدير أو مشرف قبول أفضل محاولة أو إعادة التنفيذ.",
  "A Manager or Admin can retry it.": "يمكن لمدير أو مشرف إعادة التنفيذ.",
  "Back in the pipeline · {status}": "عادت الخطوة إلى مسار العمل · {status}",

  // ── The team at work, step by step (chat/team-model.ts, chat/TeamPanel.tsx) ──
  "{agent} {activity}": "{agent}: {activity}",
  "The Manager is reading your brief": "المدير يقرأ البريف",
  "The Manager asked you one question": "لدى المدير سؤال واحد لك",
  "Waiting for your brief": "بانتظار البريف منك",
  "Brief locked": "اكتمل البريف",
  "Next: the plan": "التالي: الخطة",
  "Plan v{version} is waiting for your approval": "النسخة {version} من الخطة بانتظار موافقتك",
  "The Manager is drafting the plan": "المدير يعدّ الخطة",
  "Tell the Manager what to adjust": "اكتب للمدير ما يجب تعديله",
  "Plan v{version} approved": "تمت الموافقة على النسخة {version} من الخطة",
  "Create##step": "الإنتاج",
  "Copy, visuals and platform cuts": "النصوص والصور والفيديو ونسخ المنصات",
  "An agent needs your input": "أحد الوكلاء بحاجة إليك",
  "Every post written, rendered and cut": "اكتملت كتابة المنشورات وتوليد صورها وتجهيزها للمنصات",
  "Starting work": "جارٍ بدء العمل",
  "Approve##step": "الموافقة",
  "{count} posts are waiting for you": {
    one: "منشور واحد بانتظارك",
    two: "منشوران بانتظارك",
    few: "{count} منشورات بانتظارك",
    many: "{count} منشورًا بانتظارك",
    other: "{count} منشور بانتظارك",
  },
  "Each post is signed off before it goes out": "لا يُنشر أي منشور قبل الموافقة عليه",
  "Publish##step": "النشر",
  "Everything has gone out": "نُشر كل شيء",
  "Approved posts go out in their slots": "تُنشر المنشورات الموافَق عليها في مواعيدها",
  "Scheduled at the best times": "جدولة في أفضل الأوقات",
  Learn: "التعلّم",
  "The Analyst reads the results every Monday": "يقرأ المحلل النتائج كل يوم اثنين",
  "All done": "اكتمل كل شيء",
  done: "تم",
  "waiting on you": "بانتظارك",
  "not started": "لم تبدأ بعد",
  "Team at work": "الفريق أثناء العمل",
  "Show the steps": "عرض الخطوات",

  // ── The campaign's header and next step (campaign/CampaignHeader.tsx, campaign-view-model.ts) ──
  "Campaign chat": "محادثة الحملة",
  Breadcrumb: "مسار الصفحة",
  "Briefed {time}": "بدأ البريف {time}",
  "This campaign is archived. Its posts and plan stay readable; nothing more is made.":
    "هذه الحملة مؤرشفة. تبقى منشوراتها وخطتها متاحة للقراءة، ولا يُنتَج لها شيء جديد.",
  "Answer the question": "الإجابة عن السؤال",
  "Review the plan": "مراجعة الخطة",
  "See what needs attention": "عرض ما يحتاج إلى انتباه",
  "Some of the work stopped and is waiting for a person": "توقف جزء من العمل وهو بانتظار شخص",
  "Review {count} posts": {
    one: "مراجعة منشور واحد",
    two: "مراجعة منشورين",
    few: "مراجعة {count} منشورات",
    many: "مراجعة {count} منشورًا",
    other: "مراجعة {count} منشور",
  },

  // ── The plan's summary and the Plan view (campaign/PlanSummaryCard.tsx, campaign/PlanView.tsx) ──
  "Plan summary": "ملخص الخطة",
  "Plan {version}": "الخطة، {version}",
  "The plan couldn't be loaded here. Open it to try again.":
    "تعذّر تحميل الخطة هنا. افتحها للمحاولة مرة أخرى.",
  "Ask for a plan change": "طلب تعديل على الخطة",
  "Executable plan": "الخطة التنفيذية",
  "Executable plan · {version}": "الخطة التنفيذية · {version}",
  "No plan yet.": "لا توجد خطة بعد.",
  "The Manager proposes one once the brief is clear.": "يقترح المدير خطة بعد أن يتضح البريف.",
  "Loading the plan": "جارٍ تحميل الخطة",
  "Read the whole plan before it starts. Pictures and video are only made after it is approved.":
    "اقرأ الخطة كاملة قبل أن تبدأ. لا تُنتَج الصور والفيديوهات إلا بعد الموافقة عليها.",
  "This version answers": "أُعدّت هذه النسخة استجابةً لطلب",
  "What will be delivered": "ما سيتم تسليمه",
  "Production order": "ترتيب الإنتاج",
  "Approval and what it starts": "الموافقة وما يبدأ بعدها",
  Cost: "التكلفة",
  "The estimate is for the agents' work. No price is recorded for pictures and video.":
    "التقدير خاص بعمل الوكلاء. لا يوجد سعر مسجَّل للصور والفيديو.",
  "Your decision": "قرارك",

  // ── What the plan says about itself (campaign/campaign-view-model.ts) ──
  "Started on its own (no sign-off on record)": "بدأت تلقائيًا (لا توجد موافقة مسجَّلة)",
  "Started on its own (no sign-off on record) on {date}":
    "بدأت تلقائيًا في {date} (لا توجد موافقة مسجَّلة)",
  "No campaign media has been made yet": "لم تُنتَج أي صور أو فيديوهات للحملة بعد",
  "Approved by {approvedBy} on {date}": "تمت الموافقة من {approvedBy} في {date}",
  "A newer version replaced this plan": "حلّت محل هذه الخطة نسخة أحدث",
  "This plan was set aside without being approved": "نُحّيت هذه الخطة جانبًا دون الموافقة عليها",
  "Not made": "لم يُنتَج",
  Writing: "الكتابة",
  "Platform versions": "نسخ المنصات",
  "The angles and hooks for the whole campaign": "زوايا الحملة كلها وافتتاحياتها",
  "The caption and script of each post": "كابشن كل منشور ونص الفيديو فيه",
  "The pictures and video shots of each post": "صور كل منشور ولقطات الفيديو",
  "Each post fitted to the platforms it goes to": "تهيئة كل منشور للمنصات التي يُنشر عليها",
  "Every post checked before it reaches you": "مراجعة كل منشور قبل أن يصل إليك",
  "{before} → {next}": "{before} ← {next}",
  "{count} videos: their clips are joined into one video each": {
    one: "فيديو واحد: تُدمج مقاطعه في فيديو واحد",
    two: "فيديوهان: تُدمج مقاطع كل منهما في فيديو واحد",
    few: "{count} فيديوهات: تُدمج مقاطع كل منها في فيديو واحد",
    other: "{count} فيديو: تُدمج مقاطع كل منها في فيديو واحد",
  },
  "{count} posts planned as video: no video assembler is set up on this server, so each comes out as its first clip only":
    {
      one: "منشور واحد مخطَّط كفيديو: لا توجد أداة لتجميع الفيديو على هذا الخادم، لذلك يخرج بمقطعه الأول فقط",
      two: "منشوران مخطَّطان كفيديو: لا توجد أداة لتجميع الفيديو على هذا الخادم، لذلك يخرج كل منهما بمقطعه الأول فقط",
      few: "{count} منشورات مخطَّطة كفيديو: لا توجد أداة لتجميع الفيديو على هذا الخادم، لذلك يخرج كل منها بمقطعه الأول فقط",
      many: "{count} منشورًا مخطَّطًا كفيديو: لا توجد أداة لتجميع الفيديو على هذا الخادم، لذلك يخرج كل منها بمقطعه الأول فقط",
      other:
        "{count} منشور مخطَّط كفيديو: لا توجد أداة لتجميع الفيديو على هذا الخادم، لذلك يخرج كل منها بمقطعه الأول فقط",
    },
  "{count} posts planned as video: this server's provider renders no video, so they come out as still pictures":
    {
      one: "منشور واحد مخطَّط كفيديو: الخدمة المستخدمة على هذا الخادم لا تولّد الفيديو، لذلك يخرج كصور ثابتة",
      two: "منشوران مخطَّطان كفيديو: الخدمة المستخدمة على هذا الخادم لا تولّد الفيديو، لذلك يخرجان كصور ثابتة",
      few: "{count} منشورات مخطَّطة كفيديو: الخدمة المستخدمة على هذا الخادم لا تولّد الفيديو، لذلك تخرج كصور ثابتة",
      many: "{count} منشورًا مخطَّطًا كفيديو: الخدمة المستخدمة على هذا الخادم لا تولّد الفيديو، لذلك تخرج كصور ثابتة",
      other:
        "{count} منشور مخطَّط كفيديو: الخدمة المستخدمة على هذا الخادم لا تولّد الفيديو، لذلك تخرج كصور ثابتة",
    },
  "{count} image posts: one or more pictures each": {
    one: "منشور واحد بالصور: فيه صورة أو أكثر",
    two: "منشوران بالصور: في كل منهما صورة أو أكثر",
    few: "{count} منشورات بالصور: في كل منها صورة أو أكثر",
    many: "{count} منشورًا بالصور: في كل منها صورة أو أكثر",
    other: "{count} منشور بالصور: في كل منها صورة أو أكثر",
  },
  "This plan has no pictures or video to render": "لا توجد في هذه الخطة صور أو فيديوهات لتوليدها",
  "Rendered on this server by the renderer": "تُولَّد على هذا الخادم بالخدمة المتوفرة فيه",
  "Rendered on this server by {provider}": "تُولَّد على هذا الخادم عبر {provider}",
  "This is a test server: pictures and video are stand-ins, not real renders.":
    "هذا خادم تجربة: الصور والفيديوهات مؤقتة وليست حقيقية.",
  "Started after approval": "بدأ إنتاجها بعد الموافقة",
  "Started after approval on {date}": "بدأ إنتاجها بعد الموافقة في {date}",
  "Started without a sign-off": "بدأ إنتاجها دون موافقة مسجَّلة",
  "Started on {date} without a sign-off": "بدأ إنتاجها في {date} دون موافقة مسجَّلة",
  "Not started until you approve this plan": "لا يبدأ إنتاجها قبل موافقتك على هذه الخطة",
  "Not started: this plan was not approved": "لم يبدأ إنتاجها: لم تتم الموافقة على هذه الخطة",
  "Images and video": "الصور والفيديو",
  "Every post needs its own approval before it can be scheduled":
    "كل منشور يحتاج إلى موافقة خاصة به قبل جدولته",
  "Client profile": "ملف العميل",

  // ── The deliverables, step by step (campaign/DeliverablesTracker.tsx, campaign-view-model.ts) ──
  "{count} posts · each step shows only what is recorded": {
    one: "منشور واحد · تعرض كل خطوة ما هو مسجَّل فقط",
    two: "منشوران · تعرض كل خطوة ما هو مسجَّل فقط",
    few: "{count} منشورات · تعرض كل خطوة ما هو مسجَّل فقط",
    many: "{count} منشورًا · تعرض كل خطوة ما هو مسجَّل فقط",
    other: "{count} منشور · تعرض كل خطوة ما هو مسجَّل فقط",
  },
  "Each step shows only what is recorded": "تعرض كل خطوة ما هو مسجَّل فقط",
  "No posts are on record yet.": "لا توجد منشورات مسجَّلة بعد.",
  "Deliverable {ref}": "المخرَج {ref}",
  "Open in EnmoLab: {ref}": "فتح في إنمو لاب: {ref}",
  "Open in EnmoLab": "فتح في إنمو لاب",
  "{ref}: steps": "{ref}: الخطوات",
  Written: "تمت الكتابة",
  "Writing now": "جارٍ الكتابة الآن",
  "Not written yet": "لم يُكتب بعد",
  "Not written: waiting for today's AI allowance":
    "لم يُكتب: بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
  "Writing stopped": "توقفت الكتابة",
  "Being checked now": "تجري مراجعته الآن",
  "Not checked yet": "لم يُراجَع بعد",
  "Not checked: waiting for today's AI allowance":
    "لم يُراجَع: بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
  "The check stopped": "توقفت المراجعة",
  "Shots: {ready} of {total} rendered": "اللقطات: تم توليد {ready} من {total}",
  "Shots: {ready} of {total} rendered, {failed} failed":
    "اللقطات: تم توليد {ready} من {total}، وتعذّر {failed}",
  "Shots: {ready} of {total} stand-ins drawn": "اللقطات: الصور المؤقتة الجاهزة {ready} من {total}",
  "Shots: {ready} of {total} stand-ins drawn, {failed} failed":
    "اللقطات: الصور المؤقتة الجاهزة {ready} من {total}، وتعذّر {failed}",
  "Shots planned": "تم تخطيط اللقطات",
  "Shots being planned now": "جارٍ تخطيط اللقطات الآن",
  "The shots stopped": "توقف العمل على اللقطات",
  "No shots: waiting for today's AI allowance":
    "لا توجد لقطات: بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
  "No shots yet": "لا توجد لقطات بعد",
  "The video couldn't be assembled": "تعذّر تجميع الفيديو",
  "Stopped before a video was made": "توقف العمل قبل إنتاج الفيديو",
  "Being put together now": "جارٍ تجميع الفيديو الآن",
  "Not assembled yet": "لم يُجمَّع الفيديو بعد",
  "Stand-in picture, not a video": "صورة مؤقتة وليست فيديو",
  Assembled: "تم تجميع الفيديو",
  "Still pictures, not a video": "صور ثابتة وليست فيديو",
  "First clip only, the scenes are not joined": "المقطع الأول فقط، والمشاهد غير مدمجة",
  "Waiting for another approver": "بانتظار موافقة شخص آخر",
  "Changes asked": "طُلبت تعديلات",
  "Not sent for approval yet": "لم يُرسَل للموافقة بعد",
  "happening now": "يجري الآن",
  "not done": "لم يتم بعد",
  stopped: "متوقف",
  "not the finished thing": "ليس بصورته النهائية",

  // ── What the agents made (campaign/AgentsView.tsx, campaign-view-model.ts) ──
  "Loading the agents' results": "جارٍ تحميل نتائج الوكلاء",
  "Agent results": "نتائج الوكلاء",
  "What each agent has finished so far, in the words and counts of its own stored work.":
    "ما أنجزه كل وكيل حتى الآن، بنصوص عمله المحفوظ وأرقامه.",
  "No agent has started yet.": "لم يبدأ أي وكيل بعد.",
  "The agents start working once the plan is approved.":
    "يبدأ الوكلاء العمل بعد الموافقة على الخطة.",
  "The plan has started, and no agent has a task on record yet.":
    "بدأت الخطة، ولا توجد بعد خطوة مسجَّلة لأي وكيل.",
  "Want the full record?": "تريد السجل الكامل؟",
  "Every task, plan, render and approval the system recorded, in order.":
    "كل خطوة وخطة وتوليد وموافقة سجّلها النظام، بالترتيب.",
  "Open Activity": "فتح النشاط",
  "{name}: what is held up": "{name}: ما الذي تعطّل",
  "Nothing finished yet.": "لم يكتمل شيء بعد.",
  "{name}: finished work": "{name}: العمل المكتمل",
  "Show the first {count}": "عرض أول {count} فقط",
  "Decisions on record": "القرارات المسجَّلة",
  Finished: "اكتمل العمل",
  Stopped: "متوقف",
  "{finished} of {count} agents finished": "الوكلاء الذين أنهوا عملهم: {finished} من {count}",
  "{done} of {total} done": "اكتمل {done} من {total}",
  "{count} handed to a person": {
    one: "خطوة واحدة أُحيلت إلى شخص",
    two: "خطوتان أُحيلتا إلى شخص",
    few: "{count} خطوات أُحيلت إلى شخص",
    other: "{count} خطوة أُحيلت إلى شخص",
  },
  "{count} waiting for today's AI allowance": {
    one: "خطوة واحدة بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
    two: "خطوتان بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
    few: "{count} خطوات بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
    other: "{count} خطوة بانتظار تجدد حصة الذكاء الاصطناعي اليومية",
  },
  "{count} stopped when the campaign was archived": {
    one: "خطوة واحدة توقفت عند أرشفة الحملة",
    two: "خطوتان توقفتا عند أرشفة الحملة",
    few: "{count} خطوات توقفت عند أرشفة الحملة",
    other: "{count} خطوة توقفت عند أرشفة الحملة",
  },
  "What the Manager assumed": "ما افترضه المدير",
  "What the check sent back for another pass": "ما أعادته المراجعة لجولة عمل أخرى",
  "Earlier findings acted on": "دروس سابقة تم العمل بها",
  "{count} earlier findings about this client were recorded as applied in this campaign": {
    one: "سُجِّل في هذه الحملة تطبيق درس واحد سابق عن هذا العميل",
    two: "سُجِّل في هذه الحملة تطبيق درسين سابقين عن هذا العميل",
    few: "سُجِّل في هذه الحملة تطبيق {count} دروس سابقة عن هذا العميل",
    many: "سُجِّل في هذه الحملة تطبيق {count} درسًا سابقًا عن هذا العميل",
    other: "سُجِّل في هذه الحملة تطبيق {count} درس سابق عن هذا العميل",
  },

  // ── What happened (campaign/ActivityView.tsx, campaign-view-model.ts) ──
  "Only what the system recorded: tasks, plans, renders and approvals. Nothing here is written for show.":
    "ما سجّله النظام فقط: خطوات العمل والخطط وعمليات التوليد والموافقات. لم يُكتب شيء هنا لمجرد العرض.",
  "Who is working": "من يعمل الآن",
  "The agents' states couldn't be loaded: {error}": "تعذّر تحميل حالة الوكلاء: {error}",
  "No agent has a task on record yet.": "لا توجد بعد خطوة مسجَّلة لأي وكيل.",
  "Nobody yet: the agents start once the plan is approved.":
    "لا أحد بعد: يبدأ الوكلاء بعد الموافقة على الخطة.",
  "Order of work": "ترتيب العمل",
  "Set by the plan, once there is one": "تحدده الخطة عند وجودها",
  "Where people decide": "القرارات التي يتخذها الفريق",
  "What happened": "ما الذي حدث",
  Order: "الترتيب",
  "Newest first": "الأحدث أولًا",
  "Oldest first": "الأقدم أولًا",
  "Loading the activity": "جارٍ تحميل النشاط",
  "Nothing has happened yet.": "لم يحدث شيء بعد.",
  "Events on {day}": "أحداث {day}",
  "took {duration}": "المدة: {duration}",
  Selected: "الحدث المختار",
  Who: "مَن",
  "About##event": "بخصوص",
  "The whole campaign": "الحملة كلها",
  When: "متى",
  "How long": "المدة",
  "Choose an event in the list to see who it was, what it was about and when.":
    "اختر حدثًا من القائمة لتعرف من قام به وبخصوص ماذا ومتى.",
  "Open the full record": "فتح السجل الكامل",
  "This line is the task's latest attempt. The full record lists every attempt.":
    "هذا السطر عن آخر محاولة في هذه الخطوة. السجل الكامل يعرض كل المحاولات.",
  "The system": "النظام",
  "Showing the newest {count} events.": "تظهر هنا أحدث الأحداث فقط، وعددها {count}.",
  "{weekday}, {day} {month} {year}": "{weekday}، {day} {month} {year}",
  "less than a second": "أقل من ثانية",
  "{minutes} min": "{minutes} د",
  "{minutes} min {rest} s": "{minutes} د {rest} ث",
  "{hours} h": "{hours} س",
  "{hours} h {rest} min": "{hours} س {rest} د",
  "No plan yet": "لا توجد خطة بعد",
  "Plan approved by {approvedBy}": "تمت الموافقة على الخطة من {approvedBy}",
  "Plan started on its own (no sign-off on record)": "بدأت الخطة تلقائيًا (لا توجد موافقة مسجَّلة)",
  "Plan waiting for approval": "الخطة بانتظار الموافقة",
  "Plan not approved": "لم تتم الموافقة على الخطة",
  "{approved} of {count} posts approved": "المنشورات الموافَق عليها: {approved} من {count}",
  "Each post needs its own approval before it is scheduled":
    "كل منشور يحتاج إلى موافقة خاصة به قبل جدولته",

  // ── An agent's activity, attempt by attempt (agent-activity) ──
  "{name}, working": "{name}، قيد العمل",
  "Live##agent": "يعمل الآن",
  Retrying: "جارٍ إعادة المحاولة",
  "Needs a human": "بحاجة إلى شخص",
  "Call failed": "تعذّر الاتصال بالنموذج",
  "Agent activity": "نشاط الوكيل",
  "Couldn't load this agent's work. Close the panel and try again.":
    "تعذّر تحميل عمل هذا الوكيل. أغلق اللوحة وحاول مرة أخرى.",
  "{agent} has nothing on this campaign yet.": "لا يوجد لدى {agent} أي عمل في هذه الحملة بعد.",
  "This agent's work": "عمل هذا الوكيل",
  Attempts: "المحاولات",
  "Attempt {attempt}<quiet> · {outcome}</quiet>": "المحاولة {attempt}<quiet> · {outcome}</quiet>",
  "writing##attempt": "قيد الكتابة",
  "This step stopped before the agent wrote anything. Its card in the thread says why.":
    "توقفت هذه الخطوة قبل أن يكتب الوكيل أي شيء. السبب في بطاقتها داخل المحادثة.",
  "{agent} starts on this once the steps before it are done. What it thinks and writes will stream in here.":
    "يبدأ {agent} هذه الخطوة بعد اكتمال ما قبلها. يظهر هنا ما يفكّر فيه ويكتبه لحظة بلحظة.",
  "{model} · {input} in · {output} out · {seconds}s":
    "{model} · توكن الإدخال: {input} · توكن الإخراج: {output} · {seconds} ث",
  "Couldn't load this attempt.": "تعذّر تحميل هذه المحاولة.",
  Thinking: "التفكير",
  "No thinking was shared for this attempt.": "لم يُعرض التفكير في هذه المحاولة.",
  reply: "الرد",
  Result: "النتيجة",
  "Writing##now": "قيد الكتابة",
  Reply: "الرد",
  "What it was given": "ما أُعطي له",
  "Waiting for the first words…": "بانتظار أولى الكلمات…",
  "Nothing was written.": "لم يُكتب شيء.",
  "(empty)": "(فارغ)",
  none: "لا شيء",
  "Reading the brief": "قراءة البريف",
  "Planning the campaign": "تخطيط الحملة",
  "Checking the post": "مراجعة المنشور",
  "Setting the strategy": "وضع الاستراتيجية",
  "Writing the copy": "كتابة النصوص",
  "Directing the shots": "إخراج اللقطات",
  "Reviewing a take": "مراجعة محاولة",
  "Picking publish times": "اختيار أوقات النشر",
  "Reading the week's results": "قراءة نتائج الأسبوع",
  "Writing the report summary": "كتابة ملخص التقرير",
  "Reading the client's material": "قراءة مواد العميل",
  "Accepted##attempt": "مقبولة",
  "Sent back": "أُعيدت للتصحيح",
  Refused: "رفضها النموذج",
  "Cut off": "انقطع الرد",
  "Why the call failed": "سبب تعذّر الاتصال بالنموذج",
  "Sent back because": "سبب إعادتها للتصحيح",
  "{count} live": "قيد العمل الآن: {count}",
  "{count} retrying": "قيد إعادة المحاولة: {count}",
  "{count} rendering": "قيد التوليد: {count}",
  "{count} done": "مكتملة: {count}",
  "{count} need a human": "بحاجة إلى شخص: {count}",
  "{count} calls failed": "تعذّر الاتصال بالنموذج: {count}",
  "{count} queued": "في الانتظار: {count}",

  // ── Brainstorm (brainstorm) ──
  Image: "صورة",
  Link: "رابط",
  Links: "الروابط",
  "Voice note": "ملاحظة صوتية",
  "Voice notes": "الملاحظات الصوتية",
  "Choose a client in the bar above to capture an idea for it.":
    "اختر عميلًا من الشريط في الأعلى لتحفظ فكرة له.",
  "Save an idea": "حفظ فكرة",
  "A note, a link, an image or a voice note, kept with the client for the whole team.":
    "ملاحظة أو رابط أو صورة أو ملاحظة صوتية، تُحفظ لدى العميل ويراها الفريق كله.",
  "Turn it into a brief": "تحويلها إلى بريف",
  "Choose ideas and they open in the client's Brief as your message, sent only when you send it.":
    "اختر الأفكار لتُفتح في بريف العميل كرسالة منك، ولا تُرسَل إلا عندما ترسلها بنفسك.",
  "Choose ideas and they open in {client}'s Brief as your message, sent only when you send it.":
    "اختر الأفكار لتُفتح في بريف {client} كرسالة منك، ولا تُرسَل إلا عندما ترسلها بنفسك.",
  "Make it in Brief": "التنفيذ في البريف",
  "Ask for one picture and it is made right away; a campaign is made once its plan is approved.":
    "اطلب صورة واحدة فتُنتَج مباشرةً، أما الحملة فتُنتَج بعد الموافقة على خطتها.",
  "Choose at least one idea first.": "اختر فكرة واحدة على الأقل أولًا.",
  "A brief is for one client. Choose ideas from one client.":
    "البريف لعميل واحد. اختر أفكارًا تخص عميلًا واحدًا.",
  "Ideas saved in Brainstorm for {clientName}. Use them as the starting point for a brief:":
    "أفكار محفوظة في العصف الذهني للعميل {clientName}. اعتمد عليها نقطة بداية للبريف:",
  "Brainstorm keeps each client's ideas. Add a client first, then collect links, notes, images and voice notes for it.":
    "يحفظ العصف الذهني أفكار كل عميل. أضف عميلًا أولًا، ثم اجمع له الروابط والملاحظات والصور والملاحظات الصوتية.",
  "{client} / Brief": "{client} / البريف",
  "Save rough ideas for this client, then turn the promising ones into a brief.":
    "احفظ الأفكار الأولية لهذا العميل، ثم حوّل الواعدة منها إلى بريف.",
  "Every client's saved ideas. Choose a client in the bar above to add to its ideas.":
    "الأفكار المحفوظة لكل العملاء. اختر عميلًا من الشريط في الأعلى لتضيف إلى أفكاره.",
  "Capture an idea": "تدوين فكرة",
  "Saved ideas": "الأفكار المحفوظة",
  "Every client's ideas": "أفكار كل العملاء",
  "Show put-away ideas": "عرض الأفكار المؤرشفة",
  "Hide put-away ideas": "إخفاء الأفكار المؤرشفة",
  "Chosen ideas": "الأفكار المختارة",
  "{count} ideas chosen": {
    one: "تم اختيار فكرة واحدة",
    two: "تم اختيار فكرتين",
    few: "تم اختيار {count} أفكار",
    other: "تم اختيار {count} فكرة",
  },
  "Clear##choice": "إلغاء الاختيار",
  "Loading the saved ideas": "جارٍ تحميل الأفكار المحفوظة",
  "No ideas of that kind yet.": "لا توجد أفكار من هذا النوع بعد.",
  "No ideas saved for this client yet. Capture one above.":
    "لا توجد أفكار محفوظة لهذا العميل بعد. دوّن أول فكرة في الأعلى.",
  "No ideas saved yet. Choose a client in the bar above to capture the first.":
    "لا توجد أفكار محفوظة بعد. اختر عميلًا من الشريط في الأعلى لتدوين أول فكرة.",
  "From idea to work": "من الفكرة إلى العمل",
  "Idea saved for {clientName}": "تم حفظ الفكرة للعميل {clientName}",
  "What to add": "ما تريد إضافته",
  "Image address": "رابط الصورة",
  "Paste a YouTube, Instagram, TikTok or any other link":
    "الصق رابطًا من يوتيوب أو إنستغرام أو تيك توك أو أي موقع آخر",
  "Title (optional)": "العنوان (اختياري)",
  "Why it matters (optional)": "لماذا يهمنا (اختياري)",
  "Save note": "حفظ الملاحظة",
  "Save link": "حفظ الرابط",
  "Save image": "حفظ الصورة",
  "Fetching the preview…": "جارٍ جلب المعاينة…",
  "That file can't be used as a voice note. Choose an audio file.":
    "لا يمكن استخدام هذا الملف كملاحظة صوتية. اختر ملفًا صوتيًا.",
  "Stop and upload": "إيقاف ورفع",
  "The recording is uploaded. Its transcript follows on the card.":
    "تم رفع التسجيل. يظهر نصه على البطاقة بعد قليل.",
  "Save the voice note": "حفظ الملاحظة الصوتية",

  // One idea (brainstorm/BrainstormCard.tsx, brainstorm/BrainstormComments.tsx)
  "Put away": "أرشفة",
  "Put away##state": "مؤرشفة",
  "Put away##done": "تمت أرشفة الفكرة",
  "Choose “Show put-away ideas” to see it and bring it back.":
    "اختر «عرض الأفكار المؤرشفة» لتراها وتستعيدها.",
  "Brought back": "تمت استعادة الفكرة",
  "Bring back##idea": "استعادة",
  "Choose “{idea}” for a brief": "اختيار «{idea}» لبريف",
  Pinned: "مثبَّتة",
  Pin: "تثبيت",
  Unpin: "إلغاء التثبيت",
  "Someone on the team": "أحد أعضاء الفريق",
  "Turn into a brief": "تحويل إلى بريف",
  "Comments ({count})": "التعليقات ({count})",
  "Saved image": "صورة محفوظة",
  "{byline}. No preview came back for this link.": "{byline}. لم تتوفر معاينة لهذا الرابط.",
  "Open on {host}": "فتح على {host}",
  "Open on the site": "فتح على الموقع",
  "Play “{heading}”": "تشغيل «{heading}»",
  Play: "تشغيل",
  "Transcript ready": "النص المكتوب جاهز",
  "The transcript failed": "تعذّر تفريغ التسجيل نصًا",
  "Your words about it": "ملاحظتك عنه",
  "A note needs some text.": "اكتب نصًا للملاحظة.",
  "Loading comments": "جارٍ تحميل التعليقات",
  "No comments yet.": "لا توجد تعليقات بعد.",

  // ── Logo ideas (logo) ──
  "Illustrative marks only. Final brand use needs a proper design and rights review.":
    "هذه شعارات توضيحية فقط. الاستخدام النهائي للعلامة يحتاج إلى تصميم متكامل ومراجعة للحقوق.",
  "Direction {number}": "الاتجاه {number}",
  "Three directions": "ثلاثة اتجاهات",
  "One direction": "اتجاه واحد",
  Directions: "الاتجاهات",
  "Take logo direction {number} for {businessName} further: “{concept}”. Keep the idea and suggest how to finish it: the lettering, the colours, and how it reads at a small size.":
    "طوّر اتجاه الشعار {number} لنشاط {businessName}: «{concept}». حافظ على الفكرة واقترح كيف نكملها: الخط والألوان ووضوح الشعار بالحجم الصغير.",
  "Logo idea {number} for {businessName}: {concept}":
    "فكرة الشعار {number} لنشاط {businessName}: {concept}",
  "Stand-in, not a logo": "صورة مؤقتة وليست شعارًا",
  "Take it further in Brief: direction {number} for {businessName}, in {client}'s Brief":
    "تطوير الفكرة في البريف: الاتجاه {number} لنشاط {businessName}، في بريف {client}",
  "Take it further in Brief": "تطوير الفكرة في البريف",
  "Logo ideas for {businessName}": "أفكار شعار لنشاط {businessName}",
  "Making your logos… This takes a minute or two. You can leave this page and come back.":
    "جارٍ إعداد الشعارات… يستغرق ذلك دقيقة أو دقيقتين. يمكنك مغادرة الصفحة والعودة إليها.",
  "This server can't draw real logos yet, so these are stand-ins that show the steps. They aren't logos and can't be downloaded.":
    "لا يستطيع هذا الخادم رسم شعارات حقيقية بعد، لذلك هذه صور مؤقتة توضّح الخطوات. ليست شعارات ولا يمكن تنزيلها.",
  "Making your logos": "جارٍ إعداد الشعارات",
  "Check the spelling before you use one: AI can get letters wrong.":
    "راجع تهجئة الاسم قبل استخدام أي شعار: قد يخطئ الذكاء الاصطناعي في الحروف.",
  "Make 3 more": "إنشاء 3 أفكار أخرى",
  "Three logo directions from a business name, as a starting point. The business doesn't need to be a client yet.":
    "ثلاثة اتجاهات لشعار انطلاقًا من اسم النشاط التجاري. لا يُشترط أن يكون صاحبه عميلًا بعد.",
  "Describe the business": "وصف النشاط التجاري",
  "Filled in from {client}. Any business name works.":
    "مأخوذ من {client}. يمكنك كتابة اسم أي نشاط تجاري.",
  "Any business name works. Choose a client in the bar above to start from its name.":
    "يمكنك كتابة اسم أي نشاط تجاري. اختر عميلًا من الشريط في الأعلى لتبدأ باسمه.",
  "Business name": "اسم النشاط التجاري",
  "Type the business name": "اكتب اسم النشاط التجاري",
  "What does the business do? (optional)": "ما مجال النشاط التجاري؟ (اختياري)",
  "What style do you like? (optional)": "ما الأسلوب الذي تفضّله؟ (اختياري)",
  "For example: simple and green": "مثلًا: بسيط وبالأخضر",
  "Make logo ideas": "إنشاء أفكار شعار",
  "Loading your logo ideas": "جارٍ تحميل أفكار الشعار",
  "No logo ideas yet. Describe a business above to get three directions.":
    "لا توجد أفكار شعار بعد. صف نشاطًا تجاريًا في الأعلى لتحصل على ثلاثة اتجاهات.",
  "No logo ideas yet.": "لا توجد أفكار شعار بعد.",
  "Earlier logo ideas": "أفكار شعار سابقة",
};

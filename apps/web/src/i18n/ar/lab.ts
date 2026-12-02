import type { Dictionary } from "../index";

/** إنمو لاب: the Lab, its design workspace, the Footage shelf, short clips and the approvals queue. */
export const lab: Dictionary = {
  // Approvals: the queue (ApprovalsScreen, ApprovalFilters, ApprovalTile).
  "All platforms": "كل المنصات",
  "Filter approvals": "تصفية الموافقات",
  "Select {name}": "تحديد {name}",
  "No caption yet.": "لا يوجد كابشن بعد.",
  "Select all {count} waiting on you": "تحديد كل ما ينتظر موافقتك ({count})",
  "Loading approvals": "جارٍ تحميل الموافقات",
  "Nothing to approve.": "لا شيء بانتظار الموافقة.",
  "Posts appear here with their preview and caption once the Manager has checked them.":
    "تظهر المنشورات هنا مع المعاينة والكابشن بعد أن يراجعها المدير.",
  "Nothing waiting for approval matches these filters.":
    "لا شيء بانتظار الموافقة يطابق عوامل التصفية هذه.",
  "{count} waiting · {waitingOnMe} on you":
    "بانتظار الموافقة: {count} · بانتظارك أنت: {waitingOnMe}",
  "Batch approve": "موافقة جماعية",
  "{count} selected": "المحدد: {count}",
  "Clear##selection": "إلغاء التحديد",
  "Approve selected ({count})": "الموافقة على المحدد ({count})",
  "Approve {count}": "الموافقة ({count})",
  Plans: "الخطط",
  "Your step of the approval chain is approved on each selected post. It's logged to the audit trail as one approve-all by {user}. A post whose chain has later steps, or whose step needs another signature, waits for them; the rest go to the Publisher to be scheduled.":
    "تُسجَّل الموافقة على خطوتك من سلسلة الموافقات في كل منشور محدد، وتُدوَّن في سجل التدقيق كموافقة جماعية واحدة من {user}. المنشور الذي بقيت له خطوات لاحقة، أو تحتاج خطوته إلى توقيع آخر، ينتظرها؛ والبقية تنتقل إلى مسؤول النشر لجدولتها.",

  // Approvals: what the page and each round say (approvals-model).
  "Campaign plans waiting for approval, for {client}, and running ones you can ask more of. Nothing is generated until a plan is approved.":
    "خطط حملات {client} التي بانتظار الموافقة، والخطط الجارية التي يمكنك طلب المزيد منها. لا يُولَّد شيء قبل الموافقة على الخطة.",
  "Campaign plans waiting for approval, across all clients, and running ones you can ask more of. Nothing is generated until a plan is approved.":
    "خطط الحملات التي بانتظار الموافقة لدى كل العملاء، والخطط الجارية التي يمكنك طلب المزيد منها. لا يُولَّد شيء قبل الموافقة على الخطة.",
  "Posts waiting for sign-off, for {client}, newest first. Approve them one at a time, or select several and approve them together.":
    "منشورات {client} التي بانتظار الموافقة، الأحدث أولًا. يمكنك الموافقة عليها واحدًا تلو الآخر، أو تحديد عدد منها والموافقة عليها معًا.",
  "Posts waiting for sign-off, across all clients, newest first. Approve them one at a time, or select several and approve them together.":
    "المنشورات التي بانتظار الموافقة لدى كل العملاء، الأحدث أولًا. يمكنك الموافقة عليها واحدًا تلو الآخر، أو تحديد عدد منها والموافقة عليها معًا.",
  "Waiting on someone else": "بانتظار شخص آخر",
  "You signed · {approvals} of {required} · {count} more approvers needed": {
    one: "سُجّلت موافقتك · {approvals} من {required} · تلزم موافقة أخرى",
    two: "سُجّلت موافقتك · {approvals} من {required} · تلزم موافقتان أخريان",
    few: "سُجّلت موافقتك · {approvals} من {required} · تلزم {count} موافقات أخرى",
    other: "سُجّلت موافقتك · {approvals} من {required} · تلزم {count} موافقة أخرى",
  },
  "Approve {count} posts?": {
    one: "الموافقة على منشور واحد؟",
    two: "الموافقة على منشورين؟",
    few: "الموافقة على {count} منشورات؟",
    many: "الموافقة على {count} منشورًا؟",
    other: "الموافقة على {count} منشور؟",
  },
  "Approve your step on {count} posts?": {
    one: "الموافقة على خطوتك في منشور واحد؟",
    two: "الموافقة على خطوتك في منشورين؟",
    few: "الموافقة على خطوتك في {count} منشورات؟",
    many: "الموافقة على خطوتك في {count} منشورًا؟",
    other: "الموافقة على خطوتك في {count} منشور؟",
  },
  "{count} posts approved": {
    zero: "لم تتم الموافقة على أي منشور",
    one: "تمت الموافقة على منشور واحد",
    two: "تمت الموافقة على منشورين",
    few: "تمت الموافقة على {count} منشورات",
    many: "تمت الموافقة على {count} منشورًا",
    other: "تمت الموافقة على {count} منشور",
  },
  "{count} posts moved on to the next step of the chain.": {
    one: "انتقل منشور واحد إلى الخطوة التالية من السلسلة.",
    two: "انتقل منشوران إلى الخطوة التالية من السلسلة.",
    few: "انتقلت {count} منشورات إلى الخطوة التالية من السلسلة.",
    many: "انتقل {count} منشورًا إلى الخطوة التالية من السلسلة.",
    other: "انتقل {count} منشور إلى الخطوة التالية من السلسلة.",
  },
  "{count} posts skipped.": {
    one: "تم تخطي منشور واحد.",
    two: "تم تخطي منشورين.",
    few: "تم تخطي {count} منشورات.",
    many: "تم تخطي {count} منشورًا.",
    other: "تم تخطي {count} منشور.",
  },
  "They wait on the next signature of the chain.": "بانتظار التوقيع التالي في السلسلة.",
  "Your step approved on {count} posts": {
    one: "تمت الموافقة على خطوتك في منشور واحد",
    two: "تمت الموافقة على خطوتك في منشورين",
    few: "تمت الموافقة على خطوتك في {count} منشورات",
    many: "تمت الموافقة على خطوتك في {count} منشورًا",
    other: "تمت الموافقة على خطوتك في {count} منشور",
  },

  // Approvals: the Plans tab (PlansPanel, plans-model).
  "Loading plans": "جارٍ تحميل الخطط",
  "No plans yet.": "لا توجد خطط بعد.",
  "Each brief becomes a plan: what gets made for every platform and when it posts. Plans show here for approval and for anything you want to change later.":
    "كل بريف يتحول إلى خطة: ما الذي يُنتَج لكل منصة ومتى يُنشر. تظهر الخطط هنا للموافقة عليها، ولأي تعديل تريده لاحقًا.",
  "{count} plans · {waiting} waiting for approval": {
    one: "خطة واحدة · بانتظار الموافقة: {waiting}",
    two: "خطتان · بانتظار الموافقة: {waiting}",
    few: "{count} خطط · بانتظار الموافقة: {waiting}",
    other: "{count} خطة · بانتظار الموافقة: {waiting}",
  },
  "{client} · plan v{version} · {count} posts · updated {time}": {
    one: "{client} · النسخة {version} من الخطة · منشور واحد · آخر تحديث {time}",
    two: "{client} · النسخة {version} من الخطة · منشوران · آخر تحديث {time}",
    few: "{client} · النسخة {version} من الخطة · {count} منشورات · آخر تحديث {time}",
    many: "{client} · النسخة {version} من الخطة · {count} منشورًا · آخر تحديث {time}",
    other: "{client} · النسخة {version} من الخطة · {count} منشور · آخر تحديث {time}",
  },
  "{client} · plan v{version} · updated {time}":
    "{client} · النسخة {version} من الخطة · آخر تحديث {time}",
  "Say what you'd like changed or added": "اكتب ما تريد تعديله أو إضافته",
  "Want more from this plan?": "هل تريد المزيد من هذه الخطة؟",
  "Make it a three-month plan, add four more reels, and target Saudi Arabia and the UAE too.":
    "اجعلها خطة لثلاثة أشهر، وأضف أربعة ريلز أخرى، واستهدف السعودية والإمارات أيضًا.",
  "This plan is approved and running, so changes start a follow-up brief for {client} that names it. The Manager plans the follow-up for your approval.":
    "تمت الموافقة على هذه الخطة وبدأ تنفيذها، لذلك تبدأ التعديلات ببريف متابعة لصالح {client} يشير إليها. يضع المدير خطة المتابعة ثم تُعرض عليك للموافقة.",
  "This plan is approved and running, so changes start a follow-up brief that names it. The Manager plans the follow-up for your approval.":
    "تمت الموافقة على هذه الخطة وبدأ تنفيذها، لذلك تبدأ التعديلات ببريف متابعة يشير إليها. يضع المدير خطة المتابعة ثم تُعرض عليك للموافقة.",
  "Start a follow-up brief": "بدء بريف متابعة",
  'Follow-up to the approved plan "{campaign}":': "متابعة للخطة المعتمدة «{campaign}»:",

  // Short clips of a recording: the panel (ClipsPanel).
  "Short clips": "مقاطع قصيرة",
  "Stretches of 15 to 60 seconds that stand alone as a post. Keep the ones you want, then render them with captions.":
    "أجزاء من 15 إلى 60 ثانية يصلح كل منها منشورًا قائمًا بذاته. احتفظ بما تريده منها، ثم ولّدها مع كتابة الكلام على الشاشة.",
  "Couldn't start the search": "تعذّر بدء البحث",
  "Find clips": "البحث عن مقاطع",
  "Find more clips": "البحث عن مقاطع أخرى",
  "The clips will appear here.": "ستظهر المقاطع هنا.",
  "Couldn't render": "تعذّر التوليد",
  "Render {count} kept clips": {
    one: "توليد المقطع المحتفظ به",
    two: "توليد المقطعين المحتفظ بهما",
    few: "توليد {count} مقاطع محتفظ بها",
    many: "توليد {count} مقطعًا محتفظًا به",
    other: "توليد {count} مقطع محتفظ به",
  },
  "No clips yet. Find clips to have some proposed.":
    "لا توجد مقاطع بعد. ابدأ البحث لتُقترح عليك مقاطع.",
  "Hide dropped clips": "إخفاء المقاطع المستبعدة",
  "Show dropped clips": "عرض المقاطع المستبعدة",

  // One proposed clip (ClipCard, clip-model).
  "Couldn't save the trim": "تعذّر حفظ القص",
  "#{rank} · {score} · {start} to {end} · {length}":
    "#{rank} · {score} · من {start} إلى {end} · {length}",
  "{score} / 10": "{score} من 10",
  "“{hook}”": "«{hook}»",
  "Make a post": "إنشاء منشور",
  Start: "البداية",
  End: "النهاية",
  "minutes:seconds": "دقائق:ثوانٍ",
  "End here": "النهاية هنا",
  "Save trim": "حفظ القص",
  Preview: "معاينة",
  "Hide preview": "إخفاء المعاينة",
  Keep: "الاحتفاظ به",
  "Keep it to try again": "الاحتفاظ به لإعادة المحاولة",
  Drop: "استبعاد",
  Dropped: "مستبعد",
  "Failed##clip": "تعذّر التوليد",
  "Type the start and end as minutes and seconds, like 1:23.4.":
    "اكتب البداية والنهاية بالدقائق والثواني، مثل 1:23.4.",
  "The clip has to end after it starts.": "يجب أن تكون نهاية المقطع بعد بدايته.",
  "A clip needs at least {count} seconds.": {
    few: "يجب ألا تقل مدة المقطع عن {count} ثوانٍ.",
    other: "يجب ألا تقل مدة المقطع عن {count} ثانية.",
  },
  "A clip can be at most {count} seconds.": {
    few: "يجب ألا تزيد مدة المقطع على {count} ثوانٍ.",
    other: "يجب ألا تزيد مدة المقطع على {count} ثانية.",
  },
  "The recording is {length} long.": "مدة التسجيل {length} فقط.",
  "Waiting to look for clips…": "بانتظار بدء البحث عن مقاطع…",
  "Reading the transcript for clips…": "جارٍ البحث عن مقاطع في نص التفريغ…",
  "Looking for clips failed.": "تعذّر البحث عن مقاطع.",
  "No clips found.": "لم يُعثر على مقاطع.",
  "Found in a sample transcript, so its words and times don't match the recording.":
    "هذا المقطع من نص تفريغ نموذجي، فكلماته وأوقاته لا تطابق التسجيل.",
  "These clips were found in a sample transcript, so their words and times don't match the recording.":
    "هذه المقاطع من نص تفريغ نموذجي، فكلماتها وأوقاتها لا تطابق التسجيل.",
  "Some of these clips were found in a sample transcript, so their words and times don't match the recording.":
    "بعض هذه المقاطع من نص تفريغ نموذجي، فكلماتها وأوقاتها لا تطابق التسجيل.",

  // Making a post from a clip (ClipPostDialog, ClipPostLine, clip-post-model).
  "The finished clip, with the caption you write, becomes a reel post in one of this client's campaigns.":
    "يصبح المقطع الجاهز، مع الكابشن الذي تكتبه، منشور ريل في إحدى حملات هذا العميل.",
  "It goes to Approvals like any other post. Nothing is published until it is approved and scheduled.":
    "ينتقل إلى الموافقات مثل أي منشور آخر، ولا يُنشر شيء قبل الموافقة عليه وجدولته.",
  "Post {ref} is waiting for approval": "المنشور {ref} بانتظار الموافقة",
  "Nothing is published until it is approved and scheduled.":
    "لا يُنشر شيء قبل الموافقة عليه وجدولته.",
  "Open it in Approvals": "فتحه في الموافقات",
  "This client has no campaign in production yet.": "لا توجد لهذا العميل حملة قيد الإنتاج بعد.",
  "A post belongs to a campaign. Make something, approve its plan, and then come back to make a post from this clip.":
    "كل منشور يتبع حملة. اطلب عملًا جديدًا ووافق على خطته، ثم عد إلى هنا لإنشاء منشور من هذا المقطع.",
  "Choose a campaign": "اختيار حملة",
  "This client has no platform switched on.": "لا توجد منصة مفعّلة لهذا العميل.",
  "Goes out on every platform you ticked. Hashtags can be written in the caption.":
    "يُنشر على كل منصة حددتها. يمكن كتابة الهاشتاغات داخل الكابشن.",
  "Write a caption for the post.": "اكتب كابشن للمنشور.",
  "The caption is {over} characters over the {limit} a post allows.":
    "تجاوز الكابشن الحد المسموح للمنشور، وهو {limit} حرف، بمقدار {over}.",
  "Choose the campaign this post belongs to.": "اختر الحملة التي يتبعها هذا المنشور.",
  "Choose at least one platform.": "اختر منصة واحدة على الأقل.",
  "That campaign isn't available any more. Choose another.":
    "لم تعد هذه الحملة متاحة. اختر حملة أخرى.",
  "This clip already has a post.": "لهذا المقطع منشور بالفعل.",
  "Post: {standing}": "المنشور: {standing}",
  "waiting for approval": "بانتظار الموافقة",
  "changes requested": "طُلبت تعديلات",
  "approved, not scheduled yet": "تمت الموافقة، ولم تتم جدولته بعد",
  scheduled: "مجدول",
  "publishing now": "قيد النشر الآن",
  published: "تم نشره",
  "failed to publish": "تعذّر نشره",
  "Open {ref} in Approvals": "فتح {ref} في الموافقات",
  "Open {ref}": "فتح {ref}",

  // The Lab's screen: its tabs, the grid's count line, the empty states (LabScreen).
  "Everything the team makes, client by client. Add a client, then start a brief.":
    "كل ما ينتجه الفريق، لكل عميل على حدة. أضف عميلًا، ثم ابدأ بريفًا.",
  "Pick a client to see only its work and download it in one zip.":
    "اختر عميلًا لعرض أعماله وحدها وتنزيلها في ملف ZIP واحد.",
  "Lab sections": "أقسام إنمو لاب",
  "Loading the Lab": "جارٍ تحميل إنمو لاب",
  "No platform frames yet.": "لا توجد إطارات للمنصات بعد.",
  "The Adapter cuts a 4:5, 1:1 and 9:16 frame from every approved master take.":
    "يجهّز منسّق المنصات من كل محاولة أساسية معتمدة إطارات بالمقاسات 4:5 و 1:1 و 9:16.",
  "Videos and images appear here as they render, after you approve a campaign plan.":
    "تظهر الفيديوهات والصور هنا تباعًا مع توليدها، بعد موافقتك على خطة الحملة.",
  "Videos and images queue here while they render, with the time each probably has left.":
    "تظهر الفيديوهات والصور هنا أثناء توليدها، مع الوقت المتبقي التقريبي لكل منها.",
  "No frame matches <quoted>“{query}”</quoted>.": "لا يوجد إطار يطابق <quoted>«{query}»</quoted>.",
  "No take matches <quoted>“{query}”</quoted>.": "لا توجد محاولة تطابق <quoted>«{query}»</quoted>.",
  "No frames match these filters.": "لا توجد إطارات تطابق عوامل التصفية هذه.",
  "No takes match these filters.": "لا توجد محاولات تطابق عوامل التصفية هذه.",
  "{count}+ frames": {
    one: "أكثر من إطار واحد",
    two: "أكثر من إطارين",
    few: "أكثر من {count} إطارات",
    many: "أكثر من {count} إطارًا",
    other: "أكثر من {count} إطار",
  },
  "{count} takes": {
    one: "محاولة واحدة",
    two: "محاولتان",
    few: "{count} محاولات",
    other: "{count} محاولة",
  },
  "{count}+ takes": {
    one: "أكثر من محاولة واحدة",
    two: "أكثر من محاولتين",
    few: "أكثر من {count} محاولات",
    other: "أكثر من {count} محاولة",
  },
  "every version": "كل النسخ",
  "current frames": "الإطارات الحالية",
  "current takes": "المحاولات الحالية",
  "Stand-ins": "صور مؤقتة",

  // The client's files in one zip, and one file alone (LabScreen's DownloadAll, DownloadLink).
  "Download all (.zip)": "تنزيل الكل (ZIP)",
  "Finding files…": "جارٍ البحث عن الملفات…",
  "Packing {done} of {total}": "جارٍ تجميع {done} من {total}",
  "Saved {count} files": {
    one: "تم حفظ ملف واحد",
    two: "تم حفظ ملفين",
    few: "تم حفظ {count} ملفات",
    many: "تم حفظ {count} ملفًا",
    other: "تم حفظ {count} ملف",
  },
  "Everything finished for {client}, in one zip.": "كل ما اكتمل لصالح {client} في ملف ZIP واحد.",
  "Couldn't read {names}: download from the take instead.":
    "تعذّرت قراءة {names}. يمكن التنزيل من المحاولة نفسها.",
  "Too much for one zip, so {names} are left for their own download.":
    "الحجم أكبر من أن يتسع له ملف ZIP واحد، لذلك بقي للتنزيل على حدة: {names}.",
  "{count} more##files": {
    one: "ملف آخر",
    two: "ملفان آخران",
    few: "{count} ملفات أخرى",
    many: "{count} ملفًا آخر",
    other: "{count} ملف آخر",
  },
  "Nothing to download yet": "لا شيء للتنزيل بعد",
  "{client} has no finished files.": "لا توجد ملفات مكتملة لدى {client}.",
  "Nothing could be saved": "تعذّر حفظ أي ملف",
  "Open the file to save it": "فتح الملف لحفظه",

  // What a client has, beside its name (LabClientLine, lab-count).
  "{count} files on the Footage shelf": {
    one: "ملف واحد في الخامات",
    two: "ملفان في الخامات",
    few: "{count} ملفات في الخامات",
    many: "{count} ملفًا في الخامات",
    other: "{count} ملف في الخامات",
  },

  // Shelves, tabs and where a deliverable stands (lab-model).
  Everything: "الكل",
  Videos: "الفيديوهات",
  "Platform frames": "إطارات المنصات",
  Footage: "الخامات",
  Carousels: "الكاروسيل",
  Stories: "الستوري",
  "The test server drew a picture in place of each video shot here: none of these is a video.":
    "رسم خادم التجربة هنا صورة بدلًا من كل لقطة فيديو: لا يوجد بينها أي فيديو.",
  "{standIns} of these {count} are pictures the test server drew in place of a video shot, not videos.":
    "{standIns} من أصل {count} هنا صور رسمها خادم التجربة بدلًا من لقطات الفيديو، وليست فيديوهات.",
  "Being checked": "قيد المراجعة",
  Revising: "قيد التعديل",
  "Ready for your review": "جاهز لمراجعتك",
  "Test stand-ins, ready to review": "صور تجريبية مؤقتة، جاهزة للمراجعة",
  "Scheduled (test stand-ins)": "مجدول (صور تجريبية)",
  "Going out": "قيد النشر",

  // What is rendering now, and how long it has left (RenderingNow, lab-model).
  "· v{version} · Video · {campaign}": "· النسخة {version} · فيديو · {campaign}",
  "· v{version} · Image · {campaign}": "· النسخة {version} · صورة · {campaign}",
  "{shot} v{version}": "{shot}، النسخة {version}",
  "Usually ready in under a minute": "يجهز عادةً خلال أقل من دقيقة",
  "Usually ready in about {count} min": {
    one: "يجهز عادةً خلال دقيقة تقريبًا",
    two: "يجهز عادةً خلال دقيقتين تقريبًا",
    few: "يجهز عادةً خلال {count} دقائق تقريبًا",
    other: "يجهز عادةً خلال {count} دقيقة تقريبًا",
  },
  "Waiting for a render slot": "بانتظار دوره في التوليد",
  "Taking longer than usual": "يستغرق وقتًا أطول من المعتاد",
  "Less than a minute left": "بقي أقل من دقيقة",
  "About {count} min left": {
    one: "بقيت دقيقة تقريبًا",
    two: "بقيت دقيقتان تقريبًا",
    few: "بقيت {count} دقائق تقريبًا",
    other: "بقيت {count} دقيقة تقريبًا",
  },

  // The deliverables tab (DeliverablesPanel, DeliverableCard).
  "Nothing for {client} yet.": "لا شيء لدى {client} بعد.",
  "Each post a brief produces lands here as one deliverable: open it, play it, change it, approve it.":
    "كل منشور ينتج عن بريف يصل إلى هنا كمخرَج واحد، يمكنك فتحه وتشغيله وتعديله والموافقة عليه.",
  "Or make something yourself in the design workspace": "أو صمّم شيئًا بنفسك في مساحة التصميم",
  "Waiting on you": "بانتظارك",
  "{count} deliverables": {
    one: "مخرَج واحد",
    two: "مخرَجان",
    few: "{count} مخرجات",
    many: "{count} مخرَجًا",
    other: "{count} مخرَج",
  },
  "{count} deliverables of {total}": {
    one: "مخرَج واحد من أصل {total}",
    two: "مخرَجان من أصل {total}",
    few: "{count} مخرجات من أصل {total}",
    many: "{count} مخرَجًا من أصل {total}",
    other: "{count} مخرَج من أصل {total}",
  },
  "{count} pictures from conversations": {
    one: "صورة واحدة من المحادثات",
    two: "صورتان من المحادثات",
    few: "{count} صور من المحادثات",
    other: "{count} صورة من المحادثات",
  },
  "{count}+ pictures from conversations": {
    one: "أكثر من صورة واحدة من المحادثات",
    two: "أكثر من صورتين من المحادثات",
    few: "أكثر من {count} صور من المحادثات",
    other: "أكثر من {count} صورة من المحادثات",
  },
  "Nothing is waiting on you.": "لا شيء بانتظارك.",
  "Nothing of this kind yet.": "لا شيء من هذا النوع بعد.",
  "Show everything": "عرض الكل",
  "Open {ref} in the Studio": "فتح {ref} في الاستوديو",
  "Drawn by the test server, not a finished piece": "رسمها خادم التجربة، وليست عملًا نهائيًا",

  // Pictures made in conversations (ConversationPictures).
  "From your conversations": "من محادثاتك",
  "Pictures asked for in a conversation, the newest version of each. They aren't part of a post.":
    "صور طُلبت في محادثة، بأحدث نسخة من كل منها. لا تتبع أي منشور.",
  "Open picture, version {version}, Test picture": "فتح الصورة، النسخة {version}، صورة تجريبية",
  "Open picture, version {version}": "فتح الصورة، النسخة {version}",
  "Drawn by the test server, not a real render.": "رسمها خادم التجربة، وليست توليدًا حقيقيًا.",
  "Open conversation": "فتح المحادثة",

  // The design workspace (DesignView, design-model).
  "Design workspace": "مساحة التصميم",
  "OpenDesign, opened inside ENMO. Your ENMO sign-in opens this client's project only. Nothing made here is published until it comes back through ENMO's approval.":
    "مساحة OpenDesign مفتوحة داخل ENMO، وتسجيل دخولك إلى ENMO يفتح مشروع هذا العميل وحده. لا يُنشر شيء مما يُصمَّم هنا قبل أن يعود إلى ENMO ويمر بالموافقات.",
  "The design workspace isn't set up on this server.": "مساحة التصميم غير مُعدّة على هذا الخادم.",
  "Opening the workspace…": "جارٍ فتح مساحة التصميم…",
  "Design workspace for {clientName}": "مساحة التصميم لدى {clientName}",
  Reload: "إعادة التحميل",
  "{client} is still being set up. Open its project first, then design for it here.":
    "لم يكتمل إعداد {client} بعد. افتح المشروع أولًا، ثم ابدأ التصميم من هنا.",
  "Each client has a design workspace of its own. Choose whose to open, here or in the bar at the top.":
    "لكل عميل مساحة تصميم خاصة به. اختر العميل الذي تريد فتح مساحته، من هنا أو من الشريط في الأعلى.",

  // Bringing a file of the workspace in (DesignFilesPanel, design-sync-model).
  "Bring into EnmoLab": "استيراد إلى إنمو لاب",
  "Bringing a file in copies it exactly as it is now. Later changes in OpenDesign don't change ENMO's copy: bring it in again to use them.":
    "استيراد الملف ينسخه كما هو الآن تمامًا. ما يتغير لاحقًا في OpenDesign لا يغيّر النسخة المحفوظة في ENMO: أعد استيراد الملف لاستخدام التغييرات.",
  "Nothing to bring in yet. Make a picture, a video or a page in the workspace, then refresh.":
    "لا شيء للاستيراد بعد. أنشئ صورة أو فيديو أو صفحة في مساحة التصميم، ثم حدّث القائمة.",
  "The files show once the workspace is open.": "تظهر الملفات بعد فتح مساحة التصميم.",
  "{client}'s design project": "مشروع التصميم لدى {client}",
  "Close the file list": "إغلاق قائمة الملفات",
  "Loading the project's files": "جارٍ تحميل ملفات المشروع",
  "Files in the design project": "ملفات مشروع التصميم",
  "· changed {time}": "· آخر تعديل {time}",
  "Bring in": "استيراد",
  "Bring in again": "إعادة الاستيراد",
  "Bring in {name}": "استيراد {name}",
  "Bring in again {name}": "إعادة استيراد {name}",
  "Being brought in": "قيد الاستيراد",
  "Being brought in…": "جارٍ الاستيراد…",
  "Changed in Design since it was brought in": "تغيّر في مساحة التصميم بعد استيراده",
  "In EnmoLab": "موجود في إنمو لاب",

  // What was brought in: the shelf and a draft's state (DesignShelf, design-sync-model).
  "Files brought in from this client's design workspace, as ENMO's own copies. A draft is used only when someone chooses to; a post's approval covers the exact version it shows.":
    "ملفات مستوردة من مساحة تصميم هذا العميل، ولها نسخ مستقلة محفوظة في ENMO. لا تُستخدم أي مسودة إلا باختيار من أحد أعضاء الفريق، وموافقة المنشور تخص النسخة المعروضة فيه تحديدًا.",
  "Open {artifact}": "فتح {artifact}",
  "Bringing it in stopped. Bring it in again.": "توقّف الاستيراد قبل اكتماله. أعد استيراد الملف.",
  "Set aside##state": "تمت التنحية",
  "Design file · download only": "ملف تصميم · للتنزيل فقط",
  "Draft · not used yet": "مسودة · لم تُستخدم بعد",
  "In use": "قيد الاستخدام",
  "In use · {where}": "قيد الاستخدام · {where}",
  "In use · {where} · replaced since": "قيد الاستخدام · {where} · حلّت محلها نسخة أحدث",
  "v{version} of {ref}'s shot": "النسخة {version} من لقطة {ref}",
  "v{version} of a conversation video": "النسخة {version} من فيديو في محادثة",
  "v{version} of a conversation picture": "النسخة {version} من صورة في محادثة",
  "v1, a new video": "النسخة 1، فيديو جديد",
  "v1, a new picture": "النسخة 1، صورة جديدة",
  "v{version} of a video": "النسخة {version} من فيديو",
  "v{version} of a picture": "النسخة {version} من صورة",

  // One draft in its dialog (DesignDraftDialog).
  "this client": "هذا العميل",
  "No longer available": "لم تعد متاحة",
  "This draft is no longer available: someone set it aside. The file in OpenDesign is untouched. Bring it in again from Design to use it.":
    "لم تعد هذه المسودة متاحة لأن أحد أعضاء الفريق اختار تنحيتها. الملف في OpenDesign لم يتغير. أعد استيراده من مساحة التصميم لاستخدامه.",
  "In use as {usedAs}": "قيد الاستخدام: {usedAs}",
  "In use as v{version}": "قيد الاستخدام: النسخة {version}",
  "· replaced since by a newer version": "· حلّت محلها نسخة أحدث",
  "Open v{version}": "فتح النسخة {version}",
  "Only pictures and videos can be used in EnmoLab. This stays a Design file: download it, or set it aside.":
    "الصور والفيديوهات وحدها يمكن استخدامها في إنمو لاب. يبقى هذا ملف تصميم، ويمكنك تنزيله أو تنحيته.",
  "Use as a new video": "استخدام كفيديو جديد",
  "Use as a new picture": "استخدام كصورة جديدة",
  "Use as the next version of…": "استخدام كنسخة تالية من…",
  "Use as the next version of {targetLabel}": "استخدام كنسخة تالية من {targetLabel}",
  "Use it": "استخدام",
  "Set aside this draft?": "تنحية هذه المسودة؟",
  "Keep it": "الإبقاء عليها",
  "ENMO's copy of {name} is removed. The file in OpenDesign stays as it is.":
    "ستُحذف النسخة المحفوظة في ENMO من {name}، ويبقى الملف في OpenDesign كما هو.",
  "ENMO's copy of {artifact} is removed; the file in OpenDesign is untouched.":
    "حُذفت النسخة المحفوظة في ENMO من {artifact}، ولم يتغير الملف في OpenDesign.",
  "{artifact}, as brought in from Design": "{artifact} كما استُورد من مساحة التصميم",
  "Nothing was kept of this file.": "لم يُحفظ شيء من هذا الملف.",
  "There is no copy to show any more.": "لم تعد هناك نسخة يمكن عرضها.",
  Pixels: "الأبعاد بالبكسل",
  "Brought in": "الاستيراد",
  "Last changed in OpenDesign": "آخر تعديل في OpenDesign",
  Used: "الاستخدام",
  "The exact copy ENMO holds": "بصمة النسخة المحفوظة في ENMO",
  // Left to right as a whole, so the mark for the part left out stays after the code.
  "sha256 {digest}…": "⁦sha256 {digest}…⁩",
  "{minutes} min {seconds} s": "{minutes} د {seconds} ث",

  // Choosing what a draft replaces, and what that will do (DesignDraftDialog, design-sync-model).
  "Shots of posts": "لقطات المنشورات",
  "Videos on no post": "فيديوهات بلا منشور",
  "Pictures on no post": "صور بلا منشور",
  "On no post": "بلا منشور",
  "{clientName}'s videos as they are now. The one you choose keeps its earlier versions; this becomes the newest.":
    "فيديوهات {clientName} كما هي الآن. الفيديو الذي تختاره يحتفظ بنسخه السابقة، وتصبح هذه المسودة أحدث نسخة منه.",
  "{clientName}'s pictures as they are now. The one you choose keeps its earlier versions; this becomes the newest.":
    "صور {clientName} كما هي الآن. الصورة التي تختارها تحتفظ بنسخها السابقة، وتصبح هذه المسودة أحدث نسخة منها.",
  "Loading what it can replace": "جارٍ تحميل ما يمكن استبداله",
  "{clientName} has no finished video to replace yet. Use it as a new video instead.":
    "لا يوجد لدى {clientName} فيديو مكتمل يمكن استبداله بعد. استخدم المسودة كفيديو جديد.",
  "{clientName} has no finished picture to replace yet. Use it as a new picture instead.":
    "لا توجد لدى {clientName} صورة مكتملة يمكن استبدالها بعد. استخدم المسودة كصورة جديدة.",
  "Conversation video v{version}": "فيديو من محادثة · النسخة {version}",
  "Conversation picture v{version}": "صورة من محادثة · النسخة {version}",
  "Video from Design v{version}": "فيديو من مساحة التصميم · النسخة {version}",
  "Picture from Design v{version}": "صورة من مساحة التصميم · النسخة {version}",
  "This post": "هذا المنشور",
  "{ref} is being published, so its visuals can't change any more":
    "يجري الآن نشر {ref}، لذلك لم يعد بالإمكان تغيير صوره أو فيديوهاته",
  "{ref}'s visuals can't change any more": "لم يعد بالإمكان تغيير صور {ref} أو فيديوهاته",
  "{ref} is published, so its visuals can't change any more":
    "تم نشر {ref}، لذلك لم يعد بالإمكان تغيير صوره أو فيديوهاته",
  "Made at {width}×{height}; this shot is {aspect}":
    "التصميم بعرض {width} وارتفاع {height}، ومقاس هذه اللقطة {aspect}",
  "Makes it the next version of {ref}'s shot.": "تصبح المسودة النسخة التالية من لقطة {ref}.",
  "Makes it v{version} of {ref}'s shot.": "تصبح المسودة النسخة {version} من لقطة {ref}.",
  "{ref} goes back to approval, and its scheduled publish is called off.":
    "يعود المنشور {ref} إلى الموافقة، ويُلغى موعد نشره.",
  "{ref} goes back to approval.": "يعود المنشور {ref} إلى الموافقة.",
  "{ref} isn't in approval, so its approval doesn't change.":
    "المنشور {ref} ليس في مرحلة الموافقة، لذلك لا يتغير شيء في موافقته.",
  "Makes it the next version of this conversation video.":
    "تصبح المسودة النسخة التالية من فيديو المحادثة هذا.",
  "Makes it the next version of this conversation picture.":
    "تصبح المسودة النسخة التالية من صورة المحادثة هذه.",
  "Makes it v{version} of this conversation video.":
    "تصبح المسودة النسخة {version} من فيديو المحادثة هذا.",
  "Makes it v{version} of this conversation picture.":
    "تصبح المسودة النسخة {version} من صورة المحادثة هذه.",
  "Makes it the next version of this video.": "تصبح المسودة النسخة التالية من هذا الفيديو.",
  "Makes it the next version of this picture.": "تصبح المسودة النسخة التالية من هذه الصورة.",
  "Makes it v{version} of this video.": "تصبح المسودة النسخة {version} من هذا الفيديو.",
  "Makes it v{version} of this picture.": "تصبح المسودة النسخة {version} من هذه الصورة.",
  "Adds it to EnmoLab as a new video of {clientName}, v1.":
    "تُضاف المسودة إلى إنمو لاب كفيديو جديد لصالح {clientName}، وهي النسخة 1.",
  "Adds it to EnmoLab as a new picture of {clientName}, v1.":
    "تُضاف المسودة إلى إنمو لاب كصورة جديدة لصالح {clientName}، وهي النسخة 1.",
  "It's on no post, so nothing goes to approval.":
    "لا يرتبط بها أي منشور، لذلك لا ينتقل شيء إلى الموافقة.",

  // After a draft was used (design-sync-model).
  "It's in EnmoLab now.": "أصبحت المسودة في إنمو لاب.",
  "Now v{version} of {ref}'s shot": "أصبحت النسخة {version} من لقطة {ref}",
  "Added as a new video": "تمت الإضافة كفيديو جديد",
  "Added as a new picture": "تمت الإضافة كصورة جديدة",
  "Now v{version} of the conversation video": "أصبحت النسخة {version} من فيديو المحادثة",
  "Now v{version} of the conversation picture": "أصبحت النسخة {version} من صورة المحادثة",
  "Now v{version} of the video": "أصبحت النسخة {version} من الفيديو",
  "Now v{version} of the picture": "أصبحت النسخة {version} من الصورة",
  "{ref} is back in approval, on v{version}.": "عاد المنشور {ref} إلى الموافقة، بالنسخة {version}.",
  "The post is back in approval, on v{version}.": "عاد المنشور إلى الموافقة، بالنسخة {version}.",
  "{ref}'s platform versions are being cut again from v{version}; approval opens after.":
    "يُعاد تجهيز نسخ المنصات للمنشور {ref} من النسخة {version}، ثم تُفتح الموافقة.",
  "Its platform versions are being cut again from v{version}; approval opens after.":
    "يُعاد تجهيز نسخ المنصات من النسخة {version}، ثم تُفتح الموافقة.",
  "The Adapter cuts {ref}'s platform versions again, and QA opens the next approval round.":
    "يعيد منسّق المنصات تجهيز نسخ المنصات للمنشور {ref}، ثم تُفتح جولة الموافقة التالية بعد مراجعة الجودة.",
  "The Adapter cuts its platform versions again, and QA opens the next approval round.":
    "يعيد منسّق المنصات تجهيز نسخ المنصات، ثم تُفتح جولة الموافقة التالية بعد مراجعة الجودة.",
  "v{version} is now current.": "النسخة {version} هي الحالية الآن.",

  // The Footage shelf (FootageShelf).
  "Raw footage and voice notes": "الخامات والملاحظات الصوتية",
  "Upload long videos and voice notes for {client}: each is written out as text the team can cut short posts from. Documents and images (decks, guidelines, sheets, reports) are kept here too and read for the client's profile.":
    "ارفع الفيديوهات الطويلة والملاحظات الصوتية الخاصة بالعميل {client}: يُفرَّغ كلام كل منها نصًا ليستخرج الفريق منه منشورات قصيرة. تُحفظ هنا أيضًا المستندات والصور (العروض وأدلة الهوية والجداول والتقارير)، وتُقرأ لإعداد ملف العميل.",
  "Pick a client to upload its footage, voice notes, PDFs and images.":
    "اختر عميلًا لرفع خاماته وملاحظاته الصوتية وملفات PDF والصور.",
  "Choose files": "اختيار ملفات",
  "Choose files to upload": "اختيار ملفات للرفع",
  "Can't upload that": "لا يمكن رفع هذا الملف",
  "{file} isn't a video, audio, image or document file.":
    "الملف {file} ليس فيديو ولا صوتًا ولا صورة ولا مستندًا.",
  "Uploading now": "قيد الرفع الآن",
  "Uploading {fileName}": "جارٍ رفع {fileName}",
  Pause: "إيقاف مؤقت",
  Resume: "استئناف",
  "Nothing uploaded for {client} yet.": "لم يُرفع شيء لصالح {client} بعد.",
  "{client}'s uploads": "الملفات المرفوعة لصالح {client}",
  Interrupted: "توقّف الرفع",
  "This upload stopped before the end. Choose the same file again and it carries on from where it got to.":
    "توقّف الرفع قبل اكتماله. اختر الملف نفسه مرة أخرى ليُستكمل من حيث توقّف.",
  "Choose the file": "اختيار الملف",
  "This upload failed.": "تعذّر رفع هذا الملف.",
  "The transcript failed.": "تعذّر تفريغ الكلام.",
  "Open file": "فتح الملف",
  "Transcript, clips and note": "التفريغ والمقاطع والملاحظة",
  "Transcript and note": "التفريغ والملاحظة",
  "Couldn't remove it": "تعذّرت إزالة الملف",
  "Remove from the shelf": "إزالة من الخامات",
  Language: "اللغة",
  "Detect the language": "اكتشاف اللغة تلقائيًا",
  Arabic: "العربية",
  English: "الإنجليزية",
  "Transcribe again": "إعادة التفريغ",
  "Transcribing again": "جارٍ إعادة التفريغ",
  "The new text will appear here.": "سيظهر النص الجديد هنا.",
  "Couldn't start it": "تعذّر البدء",
  "Note for the team": "ملاحظة للفريق",
  "Which parts matter, who is speaking.": "مثل الأجزاء المهمة ومن المتحدث.",
  "Couldn't save the note": "تعذّر حفظ الملاحظة",

  // An upload's row and its progress (upload-model, useUploader).
  "{size} GB": "{size} غيغابايت",
  "{size} TB": "{size} تيرابايت",
  "footage##upload": "خامات",
  "voice note##upload": "ملاحظة صوتية",
  "brand##upload": "ملف للعلامة",
  "reference##upload": "مرجع",
  "Recordings are protected only by their link until a private bucket is set.":
    "لا يحمي التسجيلات سوى رابطها إلى أن تُضبط مساحة تخزين خاصة.",
  "{sent} of {total} · {percent}%": "{sent} من {total} · {percent}%",
  "Continuing · {sent} of {total} · {percent}%": "استكمال الرفع · {sent} من {total} · {percent}%",
  "Paused at {percent}%": "متوقف مؤقتًا عند {percent}%",
  "Saving the file…": "جارٍ حفظ الملف…",
  "The upload stopped": "توقّف الرفع",
  "The upload stopped. Check your connection, then choose the file again to carry on.":
    "توقّف الرفع. تحقق من اتصالك، ثم اختر الملف مرة أخرى لاستكماله.",
  "Pick a client first": "اختر عميلًا أولًا",
  "Failed##upload": "تعذّر الرفع",
  "Waiting to transcribe": "بانتظار التفريغ",
  Transcribing: "قيد التفريغ",
  "Transcript failed": "تعذّر التفريغ",
  Transcribed: "تم التفريغ",
  "Sample transcript": "نص تفريغ نموذجي",
  "Sample text made without a transcription service, not what was said.":
    "نص نموذجي كُتب من دون خدمة لتفريغ الكلام، وليس ما قيل فعلًا.",

  // A transcript and the player (TranscriptView, media-state).
  "Nothing was said in this recording.": "لا يوجد كلام في هذا التسجيل.",
  "Language: {language} · made by {provider}": "اللغة: {language} · التفريغ عبر {provider}",
  "made by {provider}": "التفريغ عبر {provider}",
  "Loading the clip…": "جارٍ تحميل المقطع…",
  "This recording can't be opened. It may have been removed.":
    "تعذّر فتح هذا التسجيل. ربما أُزيل من مكانه.",
  "This clip can't be opened. It may have been removed.":
    "تعذّر فتح هذا المقطع. ربما أُزيل من مكانه.",

  // A voice note for the brief (VoiceNoteButton, useVoiceRecorder).
  "Pick a client first: a voice note is kept with its client.":
    "اختر عميلًا أولًا: تُحفظ الملاحظة الصوتية مع ملفات عميلها.",
  "Stop and transcribe": "إيقاف وتفريغ الكلام",
  "The transcript is ready.": "نص التفريغ جاهز.",
  "Use in the brief": "استخدام في البريف",
  "Use the sample anyway": "استخدام النص النموذجي رغم ذلك",
  "Voice note {stamp}": "ملاحظة صوتية {stamp}",
  "The microphone is blocked. Allow it in the browser, or choose an audio file instead.":
    "الميكروفون محظور. اسمح باستخدامه في المتصفح، أو اختر ملفًا صوتيًا بدلًا منه.",
  "No microphone was found. Choose an audio file instead.":
    "لم يُعثر على ميكروفون. اختر ملفًا صوتيًا بدلًا منه.",
  "The microphone couldn't start. Choose an audio file instead.":
    "تعذّر تشغيل الميكروفون. اختر ملفًا صوتيًا بدلًا منه.",
};

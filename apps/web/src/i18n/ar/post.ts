import type { Dictionary } from "../index";

/** One post: its card, drawer and previews; the Studio; and a shot's takes (docs/ARABIC.md). */
export const post: Dictionary = {
  // A carousel's slides, one at a time (post/CarouselViewer).
  "{position} of {count}": "{position} من {count}",
  carousel: "كاروسيل",
  slide: "شريحة",
  Slides: "الشرائح",
  "Go to slide {position}": "الانتقال إلى الشريحة {position}",
  "Next slide": "الشريحة التالية",
  "Previous slide": "الشريحة السابقة",

  // Editing the words (post/CopyEditor, copy-editing).
  "Round {round} is open on this post, at step {step} of {steps}. Saving closes it, approvals already given with it, and opens a new round.":
    "جولة الموافقة {round} مفتوحة على هذا المنشور، وهي الآن في الخطوة {step} من {steps}. الحفظ يغلقها ويلغي ما فيها من موافقات، ثم يفتح جولة جديدة.",
  "Round {round} is open on this post. Saving closes it, approvals already given with it, and opens a new round.":
    "جولة الموافقة {round} مفتوحة على هذا المنشور. الحفظ يغلقها ويلغي ما فيها من موافقات، ثم يفتح جولة جديدة.",
  "This post is approved and scheduled. Saving opens a new approval round and takes it off the schedule.":
    "تمت الموافقة على هذا المنشور وجدولته. الحفظ يفتح جولة موافقة جديدة ويلغي الجدولة.",
  "This post is approved. Saving opens a new approval round.":
    "تمت الموافقة على هذا المنشور. الحفظ يفتح جولة موافقة جديدة.",
  "Edit {ref} copy": "تعديل نص {ref}",
  Captions: "نصوص الكابشن",
  "The {platforms} captions below are what goes out. While one matches this caption it follows your edits here; edit it by hand to make it different.":
    {
      one: "ما يُنشر هو كابشن {platforms} أدناه. ما دام مطابقًا لهذا الكابشن فإنه يتغيّر مع تعديلاتك هنا، ولجعله مختلفًا عدّله مباشرةً.",
      other:
        "ما يُنشر هو كابشن كل منصة أدناه ({platforms}). ما دام أحدها مطابقًا لهذا الكابشن فإنه يتغيّر مع تعديلاتك هنا، ولجعله مختلفًا عدّله مباشرةً.",
    },
  "{platform} caption": "كابشن {platform}",
  Script: "السيناريو",
  "{length} · hook at {hookTime}": "{length} · الافتتاحية عند {hookTime}",
  Hook: "الافتتاحية",
  "Scene {index} · {from}–{to}": "المشهد {index} · من {from} إلى {to}",
  "Scene {index} voiceover": "التعليق الصوتي للمشهد {index}",
  "Scene {index} on-screen text": "النص على الشاشة في المشهد {index}",
  "Scene {index} visual note": "ملاحظة بصرية للمشهد {index}",
  "For the Visual Director; never shown to the audience.":
    "للمخرج البصري فقط، ولا تظهر للجمهور أبدًا.",
  "{count} slides": {
    one: "شريحة واحدة",
    two: "شريحتان",
    few: "{count} شرائح",
    many: "{count} شريحة",
    other: "{count} شريحة",
  },
  "Slide {index} headline": "عنوان الشريحة {index}",
  "Slide {index} body": "نص الشريحة {index}",
  "On-screen text": "النص على الشاشة",
  Hashtags: "الهاشتاغات",
  "Type a hashtag, then Enter": "اكتب هاشتاغًا ثم اضغط Enter",
  'Up to {hashtagsMax}, each a "#" and one word.': {
    by: "hashtagsMax",
    few: "حتى {hashtagsMax} هاشتاغات، كل منها كلمة واحدة تسبقها العلامة #.",
    many: "حتى {hashtagsMax} هاشتاغًا، كل منها كلمة واحدة تسبقها العلامة #.",
    other: "حتى {hashtagsMax} هاشتاغ، كل منها كلمة واحدة تسبقها العلامة #.",
  },
  "Call to action": "الدعوة إلى التفاعل",
  "Alt text": "النص البديل",
  "The API refused the copy: it still uses banned words. They are flagged above.":
    "لم يُحفظ النص لأن فيه كلمات محظورة، وهي محدَّدة أعلاه.",
  "Remove the flagged words: the API refuses banned words.":
    "احذف الكلمات المحدَّدة: لا يُحفظ نص فيه كلمات محظورة.",
  "Saving opens a new approval round for this post.": "الحفظ يفتح جولة موافقة جديدة لهذا المنشور.",
  "Edits are counted on the post.": "يُسجَّل عدد التعديلات على المنشور.",
  "Save copy": "حفظ النص",
  "Banned words: {terms}": {
    one: "كلمة محظورة: {terms}",
    two: "كلمتان محظورتان: {terms}",
    other: "كلمات محظورة: {terms}",
  },
  "“{term}”": "«{term}»",

  // What kind of post it is (post/PlatformChips).
  Reel: "ريل",
  Static: "صورة",

  // Approve, and what the toast says after it (post/PostActions).
  "{postRef} approved": "تمت الموافقة على {postRef}",
  "You can find it in EnmoLab and on the Calendar.": "تجده في إنمو لاب وفي التقويم.",
  "You signed {postRef}": "سُجّلت موافقتك على {postRef}",
  "{approvals} of {required} approvals on this step; {count} more approvers are needed before it moves on.":
    {
      one: "الموافقات في هذه الخطوة: {approvals} من {required}. تلزم موافقة شخص آخر قبل المتابعة.",
      two: "الموافقات في هذه الخطوة: {approvals} من {required}. تلزم موافقة شخصين آخرين قبل المتابعة.",
      few: "الموافقات في هذه الخطوة: {approvals} من {required}. تلزم موافقة {count} أشخاص آخرين قبل المتابعة.",
      other:
        "الموافقات في هذه الخطوة: {approvals} من {required}. تلزم موافقة {count} شخصًا آخر قبل المتابعة.",
    },
  "{postRef}: step approved": "{postRef}: تمت الموافقة على الخطوة",
  "The next step of the chain has it now.": "انتقل المنشور إلى الخطوة التالية في سلسلة الموافقات.",
  "Placeholder visuals: ask for another take of each shot before approving.":
    "الصور مؤقتة: اطلب محاولة أخرى لكل لقطة قبل الموافقة.",
  "Couldn't approve {ref}": "تعذّرت الموافقة على {ref}",

  // The card (post/PostCard, StatusPill).
  "Making your changes": "جارٍ تنفيذ تعديلاتك",
  "Version {round} · {waiting}": "النسخة {round} · {waiting}",
  "Post {ref}": "المنشور {ref}",
  "Thumbnail of {ref}": "صورة مصغّرة للمنشور {ref}",
  "Drafting…": "جارٍ الكتابة…",
  "Open {ref} details": "فتح تفاصيل {ref}",
  "Manager QA": "مراجعة المدير",
  "Still open after the automatic revision:": "ملاحظات بقيت بعد التعديل التلقائي:",
  "Open in Studio": "فتح في الاستوديو",
  "· Failed": "· تعذّر التنفيذ",

  // The drawer (post/PostDetailDrawer).
  "Untitled post": "منشور بلا عنوان",
  "Platform variants": "نسخ المنصات",
  "The Copywriter hasn't drafted this post yet.": "لم يكتب كاتب المحتوى هذا المنشور بعد.",
  "No approval round yet": "لا توجد جولة موافقة بعد",
  Shot: "اللقطة",
  "{ref} slide {index}": "{ref}، الشريحة {index}",
  "{ref} scene {index}": "{ref}، المشهد {index}",
  "{ref} shot": "لقطة من {ref}",
  "Shots · {count}": "اللقطات · {count}",
  "Open {name} in EnmoLab": "فتح {name} في إنمو لاب",
  shot: "لقطة",
  "stand-in": "صورة مؤقتة",
  clip: "مقطع",
  "Round {round}": "الجولة {round}",
  "pending##round": "قيد الانتظار",
  "approved##round": "تمت الموافقة",
  "changes requested##round": "طُلبت تعديلات",
  "cancelled##round": "ملغاة",
  "{count} human edits": {
    one: "تعديل يدوي واحد",
    two: "تعديلان يدويان",
    few: "{count} تعديلات يدوية",
    many: "{count} تعديلًا يدويًا",
    other: "{count} تعديل يدوي",
  },
  "Per platform": "لكل منصة",
  "Script · {length} · hook at {hookTime}": "السيناريو · {length} · الافتتاحية عند {hookTime}",
  "On screen: {overlayText}": "على الشاشة: {overlayText}",
  "Slides · {count}": "الشرائح · {count}",

  // The small picture of a post (post/PostPreview, format).
  "{ref} visual": "صورة {ref}",
  "{count} shots": {
    one: "لقطة واحدة",
    two: "لقطتان",
    few: "{count} لقطات",
    many: "{count} لقطة",
    other: "{count} لقطة",
  },
  "{ref} preview, still being written": "معاينة {ref}، ما زال قيد الكتابة",
  "{ref} preview: {hook}": "معاينة {ref}: {hook}",
  "{length} · {count} scenes": {
    one: "{length} · مشهد واحد",
    two: "{length} · مشهدان",
    few: "{length} · {count} مشاهد",
    many: "{length} · {count} مشهدًا",
    other: "{length} · {count} مشهد",
  },

  // Where it stands on each platform (post/PublishStatus, publishing).
  "Test only: checked like a real post, with a practice link; nothing was posted":
    "للتجربة فقط: فُحص كأنه منشور حقيقي برابط تجريبي، ولم يُنشر شيء",
  "Publishing##state": "جارٍ النشر",
  "Failed##publishing": "تعذّر النشر",
  "Time suggested": "موعد مقترح",
  "Not scheduled": "غير مجدول",

  // Asking for changes (post/RequestChangesDialog).
  Copy: "النص",
  "The Copywriter redrafts captions and script.": "يعيد كاتب المحتوى كتابة الكابشن والسيناريو.",
  Visual: "المرئيات",
  "The Visual Director reshoots.": "يعيد المخرج البصري تنفيذ اللقطات.",
  Both: "كلاهما",
  "Copy first, then new visuals.": "النص أولًا، ثم مرئيات جديدة.",
  "The Copywriter has your note, word for word.": "وصلت ملاحظتك إلى كاتب المحتوى كما كتبتها.",
  "The Visual Director has your note, word for word.": "وصلت ملاحظتك إلى المخرج البصري كما كتبتها.",
  "The Copywriter and the Visual Director have your note, word for word.":
    "وصلت ملاحظتك إلى كاتب المحتوى والمخرج البصري كما كتبتها.",
  "Request changes to {ref}": "طلب تعديلات على {ref}",
  "Say what should change. Your note goes to the agent exactly as you write it, and the post comes back for a new approval round.":
    "اكتب ما الذي يجب تعديله. تصل ملاحظتك إلى الوكيل كما تكتبها تمامًا، ثم يعود المنشور في جولة موافقة جديدة.",
  "Changes requested on {ref}": "طُلبت تعديلات على {ref}",
  "Lead with the iced cardamom latte, and land the hook in under two seconds.":
    "ابدأ بلاتيه الهيل المثلّج، واجعل الافتتاحية في أقل من ثانيتين.",
  "Sent verbatim: nothing is trimmed or rewritten on the way.":
    "تُرسَل كما هي، دون اختصار أو إعادة صياغة.",
  "What needs the work": "ما الذي يحتاج إلى تعديل",
  "This pipeline runs without the Visual Director, so the Copywriter takes the note.":
    "سير العمل هنا لا يشمل المخرج البصري، لذلك تصل الملاحظة إلى كاتب المحتوى.",
  "Visual and Both open once the pipeline's agents are known.":
    "يتاح خيارا «المرئيات» و«كلاهما» بعد معرفة الوكلاء المشاركين في سير العمل.",
  "This post has no open approval round.": "لا توجد جولة موافقة مفتوحة لهذا المنشور.",

  // One platform's version of the post (post/VariantPreview, variants).
  "{platform} can't take this kind of post, so it doesn't go out there.":
    "لا تقبل منصة {platform} هذا النوع من المنشورات، لذلك لن يُنشر عليها.",
  "{tabName} carousel": "كاروسيل {tabName}",
  "{tabName} cut": "نسخة {tabName}",
  "{tabName} cut, rendering": "نسخة {tabName}، قيد التوليد",
  "{tabName}, the uncut master": "{tabName}، الأصل دون قص",
  "The Adapter hasn't cut this platform: it goes out from the master":
    "لم يجهّز منسّق المنصات نسخة لهذه المنصة، لذلك يُنشر عليها الأصل",
  "Uncut master": "الأصل دون قص",
  "Cutting…": "جارٍ التجهيز…",
  "{alt}, rendering": "{alt}، قيد التوليد",
  "{alt}, not cut": "{alt}، لم يُجهَّز",
  "Cut failed": "تعذّر التجهيز",
  "No cut": "لا توجد نسخة",
  "{tabName} video": "فيديو {tabName}",
  "{name}, motion preview": "{name}، معاينة متحركة",
  "{name}, first clip": "{name}، المقطع الأول",
  "{name}, poster": "{name}، صورة الغلاف",
  "{name}, rendering": "{name}، قيد التوليد",
  "A real video file, joined from pictures the test server drew: a test, not a finished video":
    "ملف فيديو حقيقي، لكنه مجمَّع من صور رسمها خادم التجربة: تجربة وليس فيديو نهائيًا",
  "The Visual Director composed this reel's motion: its caption cards, cuts, music and end card. The preview plays that design; the Remotion engine renders the same.":
    "صمّم المخرج البصري حركة هذا الريل: بطاقات النص والانتقالات والموسيقى والبطاقة الختامية. تعرض المعاينة هذا التصميم، وينتجه محرك Remotion كما هو.",
  Designed: "مصمَّم",
  "Without a video engine on the API the video goes out as its first scene's clip; this preview plays every scene as the Remotion engine renders them":
    "لا يوجد محرك فيديو على الخادم، لذلك يُنشر مقطع المشهد الأول وحده؛ أما هذه المعاينة فتعرض كل المشاهد كما ينتجها محرك Remotion",
  "Without ffmpeg the video goes out as its first scene's clip; the overlays are drawn here, not burned in":
    "دون ffmpeg يُنشر مقطع المشهد الأول وحده؛ والنصوص هنا مرسومة فوق الفيديو وليست جزءًا من ملفه",
  "The scenes are joined into one video once every frame is cut":
    "تُجمَع المشاهد في فيديو واحد بعد تجهيز كل الإطارات",
  Assembling: "قيد التجميع",
  "Preview. The file is a stand-in picture, not a video": "معاينة. الملف صورة مؤقتة وليس فيديو",
  "Preview. The file is only the first {count} s": {
    one: "معاينة. الملف هو أول ثانية فقط",
    two: "معاينة. الملف هو أول ثانيتين فقط",
    few: "معاينة. الملف هو أول {count} ثوانٍ فقط",
    other: "معاينة. الملف هو أول {count} ثانية فقط",
  },
  "Preview. The file is only the first clip": "معاينة. الملف هو المقطع الأول فقط",
  "Scene {position} of {count}": "المشهد {position} من {count}",
  "Slide {position} of {count}": "الشريحة {position} من {count}",
  "{tabName}, scene {position} of {count}": "{tabName}، المشهد {position} من {count}",
  "{tabName}, slide {position} of {count}": "{tabName}، الشريحة {position} من {count}",
  "{name}: “{words}”": "{name}: «{words}»",

  // The post as each platform gets it (post/VariantTabs).
  ", not posted (test)": "، لم يُنشر (تجربة)",
  ", live": "، تم نشره",
  ", failed": "، تعذّر النشر",
  "{facts} · not cut yet": "{facts} · لم يُجهَّز بعد",
  "{platform} publishing": "النشر على {platform}",
  "TikTok rules": "قواعد تيك توك",
  "<span>SELF_ONLY</span>TikTok hasn't audited the app yet, so this goes out visible to the account alone.":
    "<span>SELF_ONLY</span>لم يعتمد تيك توك التطبيق بعد، لذلك لا يظهر المنشور إلا لصاحب الحساب.",
  "<span>AI-GENERATED</span>Labelled as AI-generated content, as TikTok requires.":
    "<span>محتوى مولَّد</span>يُنشر بوسم «مولَّد بالذكاء الاصطناعي» كما يشترط تيك توك.",
  "What {platform} gets: the caption with its hashtags":
    "ما يُنشر على {platform}: الكابشن مع الهاشتاغات",
  "characters,": "حرف،",
  "{hashtags} / {maxHashtags} hashtags": "الهاشتاغات: {hashtags} من {maxHashtags}",
  "Over {platform}'s limit: it won't publish until it's shorter.":
    "النص أطول مما يسمح به {platform}، ولن يُنشر قبل اختصاره.",
  "Scene frames": "إطارات المشاهد",
  "Scenes · {count}": "المشاهد · {count}",
  "Platform cuts": "نسخ المنصات",
  "Open the {tabName} cut": "فتح نسخة {tabName}",

  // The Studio's frame: header, panels, saving (studio/StudioScreen).
  "Loading the Studio": "جارٍ تحميل الاستوديو",
  "This deliverable can't be opened.": "تعذّر فتح هذا المخرَج.",
  "Back to EnmoLab": "العودة إلى إنمو لاب",
  "← EnmoLab": "→ إنمو لاب",
  "Share with the client": "المشاركة مع العميل",
  "Studio panels": "لوحات الاستوديو",
  Changes: "التعديلات",
  "Design##panel": "التصميم",
  Layout: "التخطيط",
  Versions: "النسخ",
  "{ref} saved": "تم حفظ {ref}",
  "The new cut is rendering; it lands here in place.":
    "النسخة الجديدة قيد التوليد، وستظهر هنا في مكانها.",
  "{ref} restored": "تمت استعادة {ref}",
  "That version is rendering again.": "هذه النسخة قيد التوليد من جديد.",
  "Couldn't restore it": "تعذّرت الاستعادة",
  "Your role can't edit the words here.": "دورك لا يتيح تعديل النص هنا.",
  "The Copywriter hasn't drafted the words yet.": "لم يكتب كاتب المحتوى النص بعد.",
  "The words can't be edited while an agent still owes this post work.":
    "لا يمكن تعديل النص قبل أن ينهي الوكلاء عملهم على هذا المنشور.",
  "Rendering the new cut. It lands here in place.":
    "النسخة الجديدة قيد التوليد، وستظهر هنا في مكانها.",
  "{line} The canvas updates here as the new version lands.":
    "{line} تتحدّث المعاينة هنا حين تصل النسخة الجديدة.",
  "Name this version": "اسم هذه النسخة",
  "Name this version (optional)": "اسم هذه النسخة (اختياري)",
  "{count} to fix: {message}": "للإصلاح ({count}): {message}",
  "Save re-renders the cut in place.": "الحفظ يعيد توليد النسخة في مكانها.",

  // Its canvas and timeline (studio/StudioCanvas, LayoutPreview, CaptionOverlay, Timeline).
  Canvas: "المعاينة",
  Places: "المواضع",
  "Layout preview": "معاينة التخطيط",
  "{platform} slide {index}, as laid out": "الشريحة {index} على {platform} حسب التخطيط",
  "{platform} the image, as laid out": "الصورة على {platform} حسب التخطيط",
  "{seconds}s": "{seconds} ث",
  "Scene {scene} card {card} words": "كلمات البطاقة {card} في المشهد {scene}",
  "Scene {scene} card {card} line {line}": "السطر {line} من البطاقة {card} في المشهد {scene}",
  "Remove line {index}": "إزالة السطر {index}",
  "Words of the scene": "من كلمات المشهد",
  "+ line": "+ سطر",
  "Scene {index}, {length}": "المشهد {index}، {length}",
  "Scene {scene} card {card}: {words}": "البطاقة {card} في المشهد {scene}: {words}",
  "Drag to change the length of scene {index}": "اسحب لتغيير مدة المشهد {index}",
  "Scene {index} shorter": "تقصير المشهد {index}",
  "Scene {index} longer": "إطالة المشهد {index}",
  "Scene {index} length in seconds": "مدة المشهد {index} بالثواني",

  // Notes to the team (studio/ChangesPanel).
  Words: "النص",
  "The Copywriter redrafts.": "يعيد كاتب المحتوى الكتابة.",
  Visuals: "المرئيات",
  "Words first, then new visuals.": "النص أولًا، ثم مرئيات جديدة.",
  "Pin a note, or say what should change.": "ثبّت ملاحظة، أو اكتب ما الذي يجب تعديله.",
  "The team has your notes, word for word. The canvas updates here as the new version lands.":
    "وصلت ملاحظاتك إلى الفريق كما كتبتها. تتحدّث المعاينة هنا حين تصل النسخة الجديدة.",
  "Asked so far": "ما طُلب حتى الآن",
  "Nothing asked yet. Pick a place under the canvas, pin a note on it, and send your notes to the team in one go.":
    "لم يُطلب شيء بعد. اختر موضعًا تحت المعاينة، وثبّت عليه ملاحظة، ثم أرسل ملاحظاتك إلى الفريق دفعة واحدة.",
  "Pinned notes": "الملاحظات المثبّتة",
  "Remove the note on {placeLabel}": "إزالة الملاحظة على {placeLabel}",
  "Note on {placeLabel}": "ملاحظة على {placeLabel}",
  "Shorter, and lead with the offer.": "أقصر، مع البدء بالعرض.",
  "Slower push-in, warmer light, keep the roll in frame.":
    "اقتراب أبطأ، وإضاءة أدفأ، مع إبقاء المنتج داخل الإطار.",
  "Pick another place under the canvas to pin a note there.":
    "اختر موضعًا آخر تحت المعاينة لتثبيت ملاحظة عليه.",
  "Pin the note": "تثبيت الملاحظة",
  "Anything else, in your own words": "أي شيء آخر، بكلماتك",
  "Keep the ending as it is.": "اترك النهاية كما هي.",
  "Who does the work": "من ينفّذ التعديل",

  // A reel's design (studio/DesignPanel): the camera, then how a scene comes in.
  Hold: "ثبات",
  "Push in": "اقتراب",
  "Pull out": "ابتعاد",
  Drift: "انسياب جانبي",
  "Cut##transition": "قطع مباشر",
  Punch: "اندفاع",
  Crossfade: "تلاشٍ متداخل",
  "Slide up": "انزلاق للأعلى",
  "Whip left": "حركة خاطفة لليسار",
  "Whip right": "حركة خاطفة لليمين",
  // A caption card: how it appears and where it sits.
  "Type letter by letter": "كتابة حرفًا حرفًا",
  "Rise in whole": "صعود دفعة واحدة",
  upper: "الثلث العلوي",
  "Lower band": "الثلث السفلي",
  "Middle band": "الثلث الأوسط",
  "None##option": "بدون",
  // The stroke drawn around its last line, and the camera as it lands.
  Underline: "خط تحتي",
  Swoosh: "خط منحنٍ",
  Circle: "دائرة",
  "Brand accent": "لون العلامة البارز",
  "Alert red": "أحمر تحذيري",
  "Soft settle": "استقرار ناعم",
  "Hard hit": "ضربة حادة",
  // The emphasis on a word, and its icon.
  "Key word": "كلمة مفتاحية",
  "Kashida stretch": "مدّ بالكشيدة",
  "Stretch with icon": "مدّ مع أيقونة",
  "Strike through": "شطب",
  Pop: "تكبير مفاجئ",
  Clock: "ساعة",
  "Phone##icon": "هاتف",
  Heart: "قلب",
  Eye: "عين",
  Coin: "عملة",
  Small: "صغير",
  "Medium##size": "متوسط",
  Large: "كبير",
  Counters: "عدّادات",
  Chips: "وسوم",
  Dark: "داكن",
  // Its fields.
  "Pick a scene under the canvas.": "اختر مشهدًا تحت المعاينة.",
  "Scene {index}": "المشهد {index}",
  "↑ Earlier": "↑ تقديم",
  "↓ Later": "↓ تأخير",
  "Length (s)": "المدة (ث)",
  "Camera##move": "حركة الكاميرا",
  "Cuts in with": "الانتقال إليه",
  "Caption words come from here, the voiceover, the hook or the call to action.":
    "تؤخذ كلمات البطاقات من هنا، أو من التعليق الصوتي أو الافتتاحية أو الدعوة إلى التفاعل.",
  Voiceover: "التعليق الصوتي",
  Cards: "بطاقات النص",
  "{count} of {max}": "{count} من {max}",
  "Add a card": "إضافة بطاقة",
  "Card {index}": "البطاقة {index}",
  "Remove card {card} of scene {scene}": "إزالة البطاقة {card} من المشهد {scene}",
  "Starts at (s)": "تبدأ عند (ث)",
  "Ends at (s)": "تنتهي عند (ث)",
  "Add a line": "إضافة سطر",
  "Comes in": "طريقة الظهور",
  Sits: "الموضع",
  Stroke: "الرسم اليدوي",
  "Stroke colour": "لون الرسم",
  "Camera punch": "اندفاع الكاميرا",
  "Plate under the words": "خلفية تحت الكلمات",
  "Line {index}": "السطر {index}",
  "+ Emphasise a word": "+ إبراز كلمة",
  Word: "الكلمة",
  Emphasis: "الإبراز",
  Colour: "اللون",
  Icon: "الأيقونة",
  "Letters before the stretch": "عدد الأحرف قبل المدّ",
  "Data cutaway": "لقطة بيانات",
  "Add an item": "إضافة عنصر",
  "Item {index}": "العنصر {index}",
  Number: "الرقم",
  Music: "الموسيقى",
  Bed: "المقطوعة",
  "End card": "البطاقة الختامية",
  Headline: "العنوان",
  Line: "السطر الثاني",
  Contact: "وسيلة التواصل",
  Theme: "المظهر",

  // A photo post's layout (studio/LayoutPanel).
  Left: "يسار",
  Right: "يمين",
  "Headline##type-style": "عنوان",
  "Body##type-style": "نص أساسي",
  "Caption##type-style": "نص صغير",
  Soft: "خفيف",
  Strong: "قوي",
  "This post has no frames to lay out.": "لا توجد في هذا المنشور إطارات لتخطيطها.",
  "Pick a slide or the image under the canvas.": "اختر شريحة أو الصورة تحت المعاينة.",
  "This frame isn't cut yet.": "لم يُجهَّز هذا الإطار بعد.",
  Template: "القالب",
  "Every frame": "كل الإطارات",
  Custom: "مخصّص",
  "Slide {index}": "الشريحة {index}",
  "The image": "الصورة",
  "← Earlier": "→ تقديم",
  "Later →": "تأخير ←",
  "Words on the frame": "النص على الإطار",
  "No words": "بدون نص",
  Position: "الموضع",
  Align: "المحاذاة",
  "Type##type-style": "نمط النص",
  Scrim: "التعتيم",
  "Put words on the frame": "إضافة نص إلى الإطار",
  "A clean frame, no words.": "إطار نظيف بدون نص.",
  "Focus, left to right": "التركيز من اليسار إلى اليمين",
  "Focus, top to bottom": "التركيز من الأعلى إلى الأسفل",
  Zoom: "التكبير",
  "Cut from": "المحاولة المستخدمة",
  Take: "محاولة",
  "Slide text": "نص الشريحة",
  Body: "النص",

  // The picked place's shot (studio/ShotPanel).
  "Pick a scene, a slide or the image under the canvas to see its shot and ask for another take of it.":
    "اختر مشهدًا أو شريحة أو الصورة تحت المعاينة لرؤية لقطتها وطلب محاولة أخرى منها.",
  "The Visual Director hasn't planned this shot yet.": "لم يخطط المخرج البصري لهذه اللقطة بعد.",
  "Loading the shot": "جارٍ تحميل اللقطة",
  "This shot can't be regenerated from here.": "لا يمكن إعادة توليد هذه اللقطة من هنا.",
  "A take of this shot is still rendering.": "ما زالت محاولة لهذه اللقطة قيد التوليد.",
  "The team is working on this post; ask once it is back for review.":
    "الفريق يعمل على هذا المنشور الآن. اطلب المحاولة حين يعود للمراجعة.",
  "This post finished a test run.": "انتهى هذا المنشور بنشر تجريبي.",
  "This post has gone out.": "تم نشر هذا المنشور.",
  "This post needs a person first.": "هذا المنشور بحاجة إلى شخص أولًا.",
  "Another take of {shotLabel} is rendering": "محاولة أخرى للقطة {shotLabel} قيد التوليد",
  "It lands here; the post keeps its current take until the new one passes review.":
    "ستظهر هنا، ويحتفظ المنشور بمحاولته الحالية إلى أن تجتاز الجديدة المراجعة.",
  "Open in the Lab": "فتح في إنمو لاب",
  "{placeLabel}, take v{version}": "{placeLabel}، النسخة {version}",
  "Visual Director: accepted · {score}/10 · {issues}":
    "المخرج البصري: مقبولة · {score}/10 · {issues}",
  "Visual Director: accepted · {score}/10": "المخرج البصري: مقبولة · {score}/10",
  "Visual Director: asked for another take · {score}/10 · {issues}":
    "المخرج البصري: مطلوب محاولة أخرى · {score}/10 · {issues}",
  "Visual Director: asked for another take · {score}/10":
    "المخرج البصري: مطلوب محاولة أخرى · {score}/10",
  Prompt: "البرومبت",

  // What happened to it, and its files (studio/VersionsPanel, DownloadMenu, studio-model).
  "Nothing yet: this is the first version, and the team hasn't started on it.":
    "لا شيء بعد: هذه هي النسخة الأولى، ولم يبدأ الفريق العمل عليها.",
  "Version log": "سجل النسخ",
  "Restore version {version}": "استعادة النسخة {version}",
  "{agent} set the angle": "{agent}: تم تحديد زاوية الطرح",
  "{agent} set the angle (revision {revision})":
    "{agent}: تم تحديد زاوية الطرح (التعديل {revision})",
  "{agent} wrote the copy": "{agent}: تمت كتابة النص",
  "{agent} wrote the copy (revision {revision})": "{agent}: تمت كتابة النص (التعديل {revision})",
  "{agent} directed the shots": "{agent}: تم إخراج اللقطات",
  "{agent} directed the shots (revision {revision})":
    "{agent}: تم إخراج اللقطات (التعديل {revision})",
  "{agent} cut it for each platform": "{agent}: تم تجهيز نسخة لكل منصة",
  "{agent} cut it for each platform (revision {revision})":
    "{agent}: تم تجهيز نسخة لكل منصة (التعديل {revision})",
  "{agent} checked it": "{agent}: تمت المراجعة",
  "{agent} checked it (revision {revision})": "{agent}: تمت المراجعة (التعديل {revision})",
  "{agent} needs a person": "{agent}: بحاجة إلى شخص",
  "{agent} needs a person (revision {revision})": "{agent}: بحاجة إلى شخص (التعديل {revision})",
  "The team's cut": "نسخة الفريق",
  "The team": "الفريق",
  "The client asked for changes": "تعديلات مطلوبة من العميل",
  "Changes requested": "طُلبت تعديلات",
  "Test run finished, not posted": "انتهى النشر التجريبي، ولم يُنشر شيء",
  "{platform} video": "فيديو {platform}",
  "{platform} poster": "صورة غلاف {platform}",
  "{platform} frame": "إطار {platform}",
  "{platform} frame {index}": "إطار {platform} رقم {index}",
  "Shot {shotId} v{version}": "اللقطة {shotId}، النسخة {version}",
  "Shot v{version}": "اللقطة، النسخة {version}",

  // What the post can take right now (studio/studio-model, cut-draft).
  "Manager is reviewing…": "المدير يراجع العمل…",
  "Strategist is planning…": "خبير الاستراتيجية يضع الخطة…",
  "Copywriter is writing…": "كاتب المحتوى يكتب النص…",
  "Visual Director is rendering…": "المخرج البصري يولّد اللقطات…",
  "Adapter is adapting…": "منسّق المنصات يجهّز النسخ…",
  "Analyst is analysing…": "المحلل يدرس النتائج…",
  "Publisher is scheduling…": "مسؤول النشر يجدول النشر…",
  "Media Buyer is planning the budget…": "خبير الإعلانات يخطط الميزانية…",
  "The team is on it…": "الفريق يعمل عليه…",
  "Something here needs a person.": "هناك ما يحتاج إلى شخص هنا.",
  "the next approver": "صاحب الموافقة التالية",
  "This post was made from a clip, so no agent can revise it: edit its caption by hand.":
    "هذا المنشور مأخوذ من مقطع جاهز، لذلك لا يعدّله الوكلاء: عدّل الكابشن بنفسك.",
  "Waiting on {on}. You can still edit the words or ask for another take, which reopens the approval.":
    "بانتظار {on}. ما زال بإمكانك تعديل النص أو طلب محاولة أخرى، وهذا يعيد فتح الموافقة.",
  "{line} Notes can go once it is back for review.":
    "{line} يمكن إرسال الملاحظات حين يعود المنشور للمراجعة.",
  "Rendering the new cut. Notes can go once it is back for review.":
    "النسخة الجديدة قيد التوليد. يمكن إرسال الملاحظات حين يعود المنشور للمراجعة.",
  "Approved. An edit, or another take of a shot, reopens the approval with your change.":
    "تمت الموافقة. أي تعديل أو محاولة أخرى للقطة يعيد فتح الموافقة على ما تغيّر.",
  "This post finished a test run: nothing was posted to any account, and it can't be changed here any more.":
    "انتهى هذا المنشور بنشر تجريبي: لم يُنشر شيء على أي حساب، ولم يعد تغييره ممكنًا هنا.",
  "This post has gone out, so it can't be changed here any more.":
    "تم نشر هذا المنشور، ولم يعد تغييره ممكنًا هنا.",
  "Needs a person first: {reason}": "بحاجة إلى شخص أولًا: {reason}",
  "The words have no script to design.": "لا يوجد في النص سيناريو لتصميمه.",
  "The Visual Director hasn't composed this reel yet; the editor opens once it has.":
    "لم يصمّم المخرج البصري هذا الريل بعد. يُفتح المحرّر حين ينتهي منه.",
  "The Adapter hasn't cut this post yet; the editor opens once it has.":
    "لم يجهّز منسّق المنصات نسخ هذا المنشور بعد. يُفتح المحرّر حين ينتهي منها.",

  // EnmoLab's grid and its filters (vault/AssetGrid, AssetTile, FrameGroups, VaultFilters).
  Takes: "المحاولات",
  "Every frame is here": "هذه كل الإطارات",
  "Every take is here": "هذه كل المحاولات",
  "Open {label}": "فتح {label}",
  "Cut from {name}": "مأخوذة من {name}",
  "· master": "· الأصل",
  "{count} frames · {campaign}": {
    one: "إطار واحد · {campaign}",
    two: "إطاران · {campaign}",
    few: "{count} إطارات · {campaign}",
    many: "{count} إطارًا · {campaign}",
    other: "{count} إطار · {campaign}",
  },
  "Open the master {name}": "فتح الأصل {name}",
  "Open master": "فتح الأصل",
  "Frames cut from {name}": "الإطارات المأخوذة من {name}",
  Shelves: "الأقسام",
  "Search the Lab": "البحث في إنمو لاب",
  "Search prompts, campaigns and shots (s2)": "ابحث في البرومبت والحملات واللقطات (s2)",
  "Scene or slide": "المشهد أو الشريحة",
  "Any scene or slide": "أي مشهد أو شريحة",
  "Show all versions": "عرض كل النسخ",
  "frame {position}": "الإطار {position}",

  // One take in the drawer, with its versions (vault/AssetDrawer, LineageTimeline).
  "Loading take…": "جارٍ تحميل المحاولة…",
  "Loading take": "جارٍ تحميل المحاولة",
  "Take unavailable": "المحاولة غير متاحة",
  "v{version} is rendering": "النسخة {version} قيد التوليد",
  "The Visual Director has the shot back.": "عادت اللقطة إلى المخرج البصري.",
  "The Visual Director has the shot back, with your note word for word.":
    "عادت اللقطة إلى المخرج البصري مع ملاحظتك كما كتبتها.",
  "Rejected take": "محاولة مرفوضة",
  "Newest version": "أحدث نسخة",
  "Current take": "المحاولة الحالية",
  "The file host didn't allow a direct download. <link>Open the file</link> and save it from there.":
    "لا يسمح موقع استضافة الملف بالتنزيل المباشر. <link>افتح الملف</link> واحفظه من هناك.",
  "Lineage · {count} versions": {
    one: "تسلسل النسخ · نسخة واحدة",
    two: "تسلسل النسخ · نسختان",
    few: "تسلسل النسخ · {count} نسخ",
    many: "تسلسل النسخ · {count} نسخة",
    other: "تسلسل النسخ · {count} نسخة",
  },
  "Revisions · {count}": "التعديلات · {count}",
  Revisions: "التعديلات",
  "Ask for a revision": "طلب تعديل",
  "A take of this shot is still rendering. Regenerate once it lands.":
    "ما زالت محاولة لهذه اللقطة قيد التوليد. يمكن إعادة التوليد بعد وصولها.",
  "Ask for a change in its conversation": "طلب تعديل في محادثتها",
  QUEUED: "في الانتظار",
  RENDERING: "قيد التوليد",
  READY: "جاهزة",
  FAILED: "تعذّر التوليد",
  REJECTED: "مرفوضة",
  rendering: "قيد التوليد",
  ready: "جاهزة",
  failed: "تعذّر التوليد",
  rejected: "مرفوضة",
  "v{version}, current, {status}, brought in from Design":
    "النسخة {version}، الحالية، {status}، مستوردة من مساحة التصميم",
  "v{version}, current, {status}": "النسخة {version}، الحالية، {status}",
  "v{version}, from design, {status}": "النسخة {version}، من مساحة التصميم، {status}",
  "v{version}, {status}": "النسخة {version}، {status}",

  // Asking for the next version, and the exchange so far (vault/RegenerateForm, RevisionChat).
  "This version was made in Design. Regenerate asks the Visual Director for a fresh take of the shot from its plan; it doesn't change the design. To change the design itself, change it in <link>Design</link> and bring it in again.":
    "أُعدّت هذه النسخة في مساحة التصميم. إعادة التوليد تطلب من المخرج البصري محاولة جديدة للقطة حسب خطتها، ولا تغيّر التصميم. لتغيير التصميم نفسه، عدّله في <link>مساحة التصميم</link> ثم استورده من جديد.",
  "Say what to change. The Visual Director gets this take's shot, the post's copy and the brand back, and renders the next version here. Posts keep the current take until the new one passes review.":
    "اكتب ما الذي يجب تغييره. يرجع المخرج البصري إلى خطة اللقطة ونص المنشور وهوية العلامة، ثم يولّد النسخة التالية هنا. تحتفظ المنشورات بالمحاولة الحالية إلى أن تجتاز الجديدة المراجعة.",
  "Instruction (optional)": "التعليمات (اختيارية)",
  "Warmer light, and bring the glass closer to camera.": "إضاءة أدفأ، مع تقريب الكأس من الكاميرا.",
  "Sent verbatim. Leave it empty to let the Visual Director re-roll the shot.":
    "تُرسَل كما هي. اتركها فارغة ليعيد المخرج البصري اللقطة كما يراها.",
  Regenerate: "إعادة التوليد",
  "No revisions yet. Ask for a change below in your own words, and the Visual Director renders the next version right here.":
    "لا توجد تعديلات بعد. اطلب تعديلًا أدناه بكلماتك، ويولّد المخرج البصري النسخة التالية هنا مباشرةً.",
  "Revision chat": "محادثة التعديلات",
  VD: "م",
  "Visual Director:": "المخرج البصري:",
  "Brought v{version} in from Design: {path}":
    "تم استيراد النسخة {version} من مساحة التصميم: {path}",
  "Brought v{version} in from Design": "تم استيراد النسخة {version} من مساحة التصميم",
  "v{version} is now the current version, exactly as it was made in Design.":
    "أصبحت النسخة {version} هي الحالية، تمامًا كما أُعدّت في مساحة التصميم.",
  "v{version} came in exactly as it was made in Design.":
    "وصلت النسخة {version} تمامًا كما أُعدّت في مساحة التصميم.",
  "Visual Director's review": "مراجعة المخرج البصري",
  "Revision round": "جولة تعديل",
  "Asked for another take after reviewing the last one.": "طُلبت محاولة أخرى بعد مراجعة السابقة.",
  "The plan changed, so the shot was planned again.": "تغيّرت الخطة، فأُعيد التخطيط للقطة.",
  "Another take, no note.": "محاولة أخرى، بلا ملاحظة.",
  "v{version} is queued.": "النسخة {version} في الانتظار.",
  "Rendering v{version}…": "جارٍ توليد النسخة {version}…",
  "v{version} is ready and is now the current take.":
    "النسخة {version} جاهزة، وأصبحت هي المحاولة الحالية.",
  "v{version} is ready.": "النسخة {version} جاهزة.",
  "v{version} didn't pass review, so the last good take stays.":
    "لم تجتز النسخة {version} المراجعة، فبقيت آخر محاولة مقبولة.",
  "v{version} failed to render.": "تعذّر توليد النسخة {version}.",

  // The marks a take wears (vault/TakeBadges, TakeFrame, media).
  "Failed##render": "تعذّر التوليد",
  "Drawn by the test server, not a real render": "رسمها خادم التجربة، وليست توليدًا حقيقيًا",
  "Made by a person in OpenDesign and brought into EnmoLab":
    "أعدّها شخص في OpenDesign ثم استُوردت إلى إنمو لاب",
  "Made by {label}": "من إنتاج {label}",
  "A branded placeholder from MockProvider, not provider output":
    "صورة مؤقتة بهوية العلامة من MockProvider، وليست من مزوّد حقيقي",
  Placeholder: "صورة مؤقتة",
  "Stand-in ready": "صورة مؤقتة جاهزة",
  "Rendering…": "جارٍ التوليد…",
  "{alt}, no render": "{alt}، بلا صورة",
  "Render failed": "تعذّر التوليد",
  "No render": "لا توجد صورة",

  // Everything known about a take (vault/TakeDetails, vault-model).
  "Negative prompt": "البرومبت السلبي",
  "Revised prompt": "البرومبت المعدَّل",
  Camera: "الكاميرا",
  "Cut##crop": "القص",
  "The Adapter's plan for this frame is unreadable.": "تعذّرت قراءة خطة منسّق المنصات لهذا الإطار.",
  "From <link>its master take</link><crop>, centred on {across}% × {down}% at {zoom}× zoom.</crop>":
    "من <link>المحاولة الأصلية</link><crop>، والتركيز عند {across}% أفقيًا و{down}% عموديًا بتكبير {zoom}×.</crop>",
  headline: "عنوان",
  body: "نص أساسي",
  "caption##type-style": "نص صغير",
  top: "أعلى",
  center: "وسط",
  bottom: "أسفل",
  left: "يسار",
  right: "يمين",
  "scrim none": "بدون تعتيم",
  "scrim soft": "تعتيم خفيف",
  "scrim strong": "تعتيم قوي",
  "A clean frame: no words set on it.": "إطار نظيف بدون نص عليه.",
  "Made in Design, so the Visual Director doesn't review it. The post's approval covers this exact version.":
    "أُعدّت في مساحة التصميم، لذلك لا يراجعها المخرج البصري. موافقة المنشور تشمل هذه النسخة بعينها.",
  "Made in Design, so the Visual Director doesn't review it.":
    "أُعدّت في مساحة التصميم، لذلك لا يراجعها المخرج البصري.",
  "The Visual Director reviews every take once it renders.":
    "يراجع المخرج البصري كل محاولة بعد توليدها.",
  "Awaiting the Visual Director's review.": "بانتظار مراجعة المخرج البصري.",
  "Not reviewed.": "لم تُراجَع.",
  "Regenerate##verdict": "مطلوب محاولة أخرى",
  "take {attempt} · {date}": "المحاولة {attempt} · {date}",
  "Review issues": "ملاحظات المراجعة",
  Origin: "المصدر",
  "The Visual Director's shot list": "قائمة لقطات المخرج البصري",
  "The Visual Director's review asked for another take": "مراجعة المخرج البصري طلبت محاولة أخرى",
  "Regenerated in EnmoLab": "أُعيد توليدها في إنمو لاب",
  "Asked for in a conversation": "طُلبت في محادثة",
  "Exact copy": "بصمة الملف",
  "Brought in by": "من استوردها",
  Provider: "المزوّد",
  "Not rendered yet": "لم يُولَّد بعد",
  "Created by": "من أنشأها",
  Adapter: "منسّق المنصات",
  "Visual Director": "المخرج البصري",
  Created: "تاريخ الإنشاء",
  "scene {sceneIndex}": "المشهد {sceneIndex}",
  "slide {slideIndex}": "الشريحة {slideIndex}",
  Seed: "رقم البذرة",
  Asset: "المعرّف",

  // The video player's own buttons (post/usePlayerLabels.ts).
  "Pause video": "إيقاف الفيديو مؤقتًا",
  "Mute sound": "كتم الصوت",
  "Unmute sound": "تشغيل الصوت",
  "Change volume": "مستوى الصوت",
  "Enter Fullscreen": "ملء الشاشة",
  "Exit fullscreen": "الخروج من ملء الشاشة",
};

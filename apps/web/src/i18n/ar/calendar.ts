import type { Dictionary } from "../index";

/**
 * The calendar and the publishing plan, results and reports, media plans, Overview, Home and the
 * posts' board. A figure like 1.0× stands between ⁦ and ⁩, which keep the × on its right.
 */
export const calendar: Dictionary = {
  // Pieces of dates, lists and labels, used all over
  "{money}, {time}": "{money}، {time}",
  "{a} · {b}": "{a} · {b}",
  "{a} or {b}": "{a} أو {b}",
  "{label} {value}": "{label}: {value}",
  "{from} to {to}": "من {from} إلى {to}",
  Mon: "الاثنين",
  Tue: "الثلاثاء",
  Wed: "الأربعاء",
  Thu: "الخميس",
  Fri: "الجمعة",
  Sat: "السبت",
  Sun: "الأحد",
  Mo: "اثنين",
  Tu: "ثلاثاء",
  We: "أربعاء",
  Th: "خميس",
  Fr: "جمعة",
  Sa: "سبت",
  Su: "أحد",

  // The calendar: the page and its header
  "Scheduled, suggested and planned posts in each client's own time zone.<span> Drag a scheduled post to another day to move it.</span>":
    "المنشورات المجدولة والمقترحة والمخطَّطة، كلٌّ بتوقيت عميلها.<span> اسحب منشورًا مجدولًا إلى يوم آخر لنقله.</span>",
  "Publishing plan, {count} times waiting for approval": {
    one: "خطة النشر، موعد واحد بانتظار الموافقة",
    two: "خطة النشر، موعدان بانتظار الموافقة",
    few: "خطة النشر، {count} مواعيد بانتظار الموافقة",
    many: "خطة النشر، {count} موعدًا بانتظار الموافقة",
    other: "خطة النشر، {count} موعد بانتظار الموافقة",
  },
  "Previous month": "الشهر السابق",
  "Next month": "الشهر التالي",
  "By post": "حسب المنشور",
  "Loading the month…": "جارٍ تحميل الشهر…",
  "Nothing planned for {month} yet. Approved posts show up here.":
    "لا شيء مخطَّط في {month} بعد. تظهر هنا المنشورات التي تمت الموافقة عليها.",
  "{count} publish jobs · {suggested} suggested · {ghosts} planned": {
    zero: "لا عمليات نشر بعد · المقترح: {suggested} · المخطَّط: {ghosts}",
    one: "عملية نشر واحدة · المقترح: {suggested} · المخطَّط: {ghosts}",
    two: "عمليتا نشر · المقترح: {suggested} · المخطَّط: {ghosts}",
    few: "{count} عمليات نشر · المقترح: {suggested} · المخطَّط: {ghosts}",
    many: "{count} عملية نشر · المقترح: {suggested} · المخطَّط: {ghosts}",
    other: "{count} عملية نشر · المقترح: {suggested} · المخطَّط: {ghosts}",
  },
  "{post} moved to {time}": "تم نقل {post} إلى {time}",
  "{reason} ({timezone} time)": "{reason} (بتوقيت {timezone})",
  "The optimizer's best free hour that day.": "أفضل ساعة متاحة في ذلك اليوم حسب النظام.",
  "Couldn't move {post} to {day}": "تعذّر نقل {post} إلى يوم {day}",

  // The month, its days and what drags on it
  "Publish jobs and planned posts by day, in each client's own time zone":
    "عمليات النشر والمنشورات المخطَّطة يومًا بيوم، كلٌّ بتوقيت عميلها",
  "Drag with a pointer to move this post to another day. With the keyboard, press Enter to open it and choose Move to date.":
    "اسحب المنشور بالمؤشر لنقله إلى يوم آخر. وبلوحة المفاتيح: اضغط Enter لفتحه ثم اختر «النقل إلى تاريخ».",
  "{client} on {platform}": "{client} على {platform}",
  "Picked up {post}.": "تم التقاط {post}.",
  "Over {day}.": "فوق يوم {day}.",
  "Not over a day you can move it to.": "لا يمكن النقل إلى هذا المكان.",
  "Dropped on {day}; finding the best hour that day.":
    "تم الإفلات على يوم {day}؛ جارٍ البحث عن أفضل ساعة في ذلك اليوم.",
  "Dropped outside the calendar; nothing moved.": "تم الإفلات خارج التقويم؛ لم يُنقل شيء.",
  "Move cancelled.": "أُلغي النقل.",
  "{day}, today": "{day}، اليوم",
  "Show all {count} posts on {day}": {
    one: "عرض المنشور الوحيد يوم {day}",
    two: "عرض المنشورين يوم {day}",
    few: "عرض المنشورات كلها يوم {day}، وعددها {count}",
    many: "عرض المنشورات كلها يوم {day}، وعددها {count}",
    other: "عرض المنشورات كلها يوم {day}، وعددها {count}",
  },
  "Show all {count} on {day}": "عرض كل ما في يوم {day} ({count})",
  "+{count} more clients": {
    one: "عميل آخر",
    two: "عميلان آخران",
    few: "{count} عملاء آخرون",
    many: "{count} عميلًا آخر",
    other: "{count} عميل آخر",
  },
  "+{count} more": "المزيد ({count})",
  "{client}: {count} on {day}, planned": {
    one: "{client}: منشور واحد مخطَّط يوم {day}",
    two: "{client}: منشوران مخطَّطان يوم {day}",
    few: "{client}: {count} منشورات مخطَّطة يوم {day}",
    many: "{client}: {count} منشورًا مخطَّطًا يوم {day}",
    other: "{client}: {count} منشور مخطَّط يوم {day}",
  },
  "{client}: {count} on {day}": {
    one: "{client}: منشور واحد يوم {day}",
    two: "{client}: منشوران يوم {day}",
    few: "{client}: {count} منشورات يوم {day}",
    many: "{client}: {count} منشورًا يوم {day}",
    other: "{client}: {count} منشور يوم {day}",
  },
  "The month, with the days that have posts": "الشهر، مع الأيام التي فيها منشورات",
  "{day}, {count} posts": {
    one: "{day}، منشور واحد",
    two: "{day}، منشوران",
    few: "{day}، {count} منشورات",
    many: "{day}، {count} منشورًا",
    other: "{day}، {count} منشور",
  },
  "Nothing this month.": "لا شيء في هذا الشهر.",
  Agenda: "جدول المواعيد",

  // One item on it: its time, its state, what it means
  "{clientDayTime} client time ({clientZone}) · {viewer} your time ({viewerZone})":
    "{clientDayTime} بتوقيت العميل ({clientZone}) · {viewer} بتوقيتك ({viewerZone})",
  "{clientDayTime} ({clientZone}, also your time)":
    "{clientDayTime} ({clientZone}، وهو توقيتك أيضًا)",
  "{where} · planned · {title}": "{where} · مخطَّط · {title}",
  "{where} · {time} · suggested, waiting for approval · {title}":
    "{where} · {time} · مقترح، بانتظار الموافقة · {title}",
  "time to come": "الوقت لم يُحدَّد بعد",
  moving: "جارٍ النقل",
  "{name}, open the live post": "{name}، فتح المنشور على المنصة",
  "Picked by the Publisher": "من اختيار مسؤول النشر",
  "The optimizer's best hour": "أفضل ساعة حسب النظام",
  "Set by a teammate": "من اختيار أحد أعضاء الفريق",
  "Put it on a day: the optimizer picks that day's best free hour.":
    "ضعه في يوم محدد، ويختار النظام أفضل ساعة متاحة فيه.",
  "The post is approved, but nothing is scheduled on {platform}: the Publisher found no free slot for it inside the campaign window (or the window had passed), or its publish there was cancelled.":
    "تمت الموافقة على المنشور، لكن لا شيء مجدول على {platform}: إما أن مسؤول النشر لم يجد له موعدًا متاحًا ضمن فترة الحملة (أو أن الفترة انتهت)، أو أن نشره هناك أُلغي.",
  "Nothing is scheduled on {platform}, and another platform's publish failed: retry or cancel that one from its own chip.":
    "لا شيء مجدول على {platform}، وتعذّر النشر على منصة أخرى: أعد محاولته أو ألغِه من بطاقته.",
  "The post is going out without {platform}: nothing is scheduled there (the Publisher found no free slot for it inside the campaign window, or its publish there was cancelled).":
    "يُنشر هذا المنشور من دون {platform}: لا شيء مجدول هناك (لم يجد مسؤول النشر له موعدًا متاحًا ضمن فترة الحملة، أو أُلغي نشره هناك).",
  "The post went out without {platform}, and it has been scored: nothing is scheduled there any more.":
    "نُشر هذا المنشور من دون {platform} وتم تقييمه: لم يعد شيء يُجدول هناك.",
  "The campaign plan puts this post here; nothing is scheduled yet. Once the post is approved, the Publisher picks its slot on {platform}.":
    "هذا مكان المنشور في خطة الحملة، ولم يُجدول شيء بعد. بعد الموافقة عليه يختار مسؤول النشر موعده على {platform}.",

  // The legend
  "What the calendar shows": "ما يعرضه التقويم",
  "In the campaign plan, no time yet": "في خطة الحملة، بلا موعد بعد",
  "A time waiting for a manager's approval": "موعد بانتظار موافقة المدير",
  "Approved: goes out at its time": "تمت الموافقة: يُنشر في موعده",
  "Out on the platform": "موجود على المنصة",
  "A test run whose time came": "نشر تجريبي حان موعده",
  "Publishing failed: open it to retry": "تعذّر النشر: افتحه لإعادة المحاولة",
  "A test run: nothing is posted on the account": "نشر تجريبي: لا يُنشر شيء على الحساب",

  // Up next, and one day's list
  "Up next": "المنشورات القادمة",
  "Nothing is scheduled to go out in {month} from now on.":
    "لا شيء مجدول للنشر فيما تبقّى من {month}.",
  "{count} posts that day. Open one to see it or move it to another date.": {
    one: "منشور واحد في ذلك اليوم. افتحه لمراجعته أو لنقله إلى تاريخ آخر.",
    two: "منشوران في ذلك اليوم. افتح أحدهما لمراجعته أو لنقله إلى تاريخ آخر.",
    few: "{count} منشورات في ذلك اليوم. افتح أحدها لمراجعته أو لنقله إلى تاريخ آخر.",
    many: "{count} منشورًا في ذلك اليوم. افتح أحدها لمراجعته أو لنقله إلى تاريخ آخر.",
    other: "{count} منشور في ذلك اليوم. افتح أحدها لمراجعته أو لنقله إلى تاريخ آخر.",
  },
  "Drag from the month to move a post; here, open one to move it to another date.":
    "لنقل منشور اسحبه في عرض الشهر؛ ومن هنا افتحه لنقله إلى تاريخ آخر.",
  "Everything on {day}": "كل ما في يوم {day}",

  // One item in full: a job, a suggestion, a planned post
  "Open post": "فتح المنشور",
  "Goes out": "موعد النشر",
  Slot: "اختيار الموعد",
  Published: "تاريخ النشر",
  Why: "السبب",
  "Backed by": "مدى الثقة",
  "A person chose it": "اختاره شخص",
  "{time} your time ({timezone})": "{time} بتوقيتك ({timezone})",
  "{time} ({timezone}), waiting for approval.": "{time} ({timezone})، بانتظار الموافقة.",
  "Nothing is scheduled on {platform} until a manager approves this time in the publishing plan, beside the checks that still stand before it.":
    "لا يُجدول شيء على {platform} قبل أن يوافق المدير على هذا الموعد في خطة النشر، حيث تظهر أيضًا الفحوص المتبقية.",
  "Open the publishing plan": "فتح خطة النشر",
  "Change time": "تغيير الموعد",
  "A manager approves publishing times.": "الموافقة على مواعيد النشر من صلاحية المدير.",
  "Scheduled on {platform}": "تمت الجدولة على {platform}",
  "Schedule on date": "الجدولة في تاريخ",
  "The optimizer picks the best free hour that day, even outside the campaign window.":
    "يختار النظام أفضل ساعة متاحة في ذلك اليوم، حتى خارج فترة الحملة.",
  "Test only: this is checked like a real post, and the link is a dryrun.enmo.marketing address. Nothing is posted to {platform}.":
    "للتجربة فقط: يمر بالفحوص نفسها كأي منشور حقيقي، ورابطه عنوان على dryrun.enmo.marketing. لا يُنشر شيء على {platform}.",
  "Move to date": "النقل إلى تاريخ",
  "The optimizer picks the best free hour that day.": "يختار النظام أفضل ساعة متاحة في ذلك اليوم.",
  Move: "نقل",
  "Publishing to {platform} again": "جارٍ النشر على {platform} من جديد",
  "Queued now.": "أُضيف إلى قائمة الانتظار.",
  "Couldn't retry": "تعذّرت إعادة المحاولة",
  "Retry publish": "إعادة محاولة النشر",
  "Cancel publish": "إلغاء النشر",
  "Cancel publish##confirm": "نعم، إلغاء النشر",
  "Cancel publishing to {platform}?": "هل تريد إلغاء النشر على {platform}؟",
  "{client}'s post won't go out on {platform}. While none of the post is out, editing it and approving it again schedules it anew.":
    "لن يُنشر منشور {client} على {platform}. وما دام لم يُنشر على أي منصة، فإن تعديله والموافقة عليه من جديد يعيدان جدولته.",
  "Publishing to {platform} cancelled": "أُلغي النشر على {platform}",

  // Changing a suggested time
  "Change the time": "تغيير الموعد",
  Day: "التاريخ",
  "Time ({timezone})": "الوقت ({timezone})",
  "Why (optional)": "السبب (اختياري)",
  "The client's opening hours": "مثال: ساعات عمل العميل",
  "Kept with the new version.": "يُحفظ مع النسخة الجديدة.",
  "The new time waits for approval like the first one: nothing is scheduled yet.":
    "الموعد الجديد ينتظر الموافقة مثل الأول: لم يُجدول شيء بعد.",
  "Pick a day.": "اختر تاريخًا.",
  "Pick a time like 18:30.": "اختر وقتًا، مثل 18:30.",

  // The publishing plan: the page
  "The publishing plan shows when each client's approved posts go out. Add a client first.":
    "تعرض خطة النشر مواعيد نشر ما تمت الموافقة عليه من منشورات كل عميل. أضف عميلًا أولًا.",
  "{client} / Calendar / {campaign}": "{client} / التقويم / {campaign}",
  "{client} / Calendar": "{client} / التقويم",
  "Loading the publishing plan": "جارٍ تحميل خطة النشر",
  "The Publisher suggests when each approved post goes out on each platform. A manager approves each time before anything is scheduled.":
    "يقترح مسؤول النشر موعدًا لكل منشور تمت الموافقة عليه على كل منصة، ولا يُجدول شيء قبل أن يوافق المدير على موعده.",
  "The Publisher suggests when each approved post goes out on each platform. For this client its times are scheduled at once, without anyone approving them first.":
    "يقترح مسؤول النشر موعدًا لكل منشور تمت الموافقة عليه على كل منصة. ومع هذا العميل تُجدول المواعيد مباشرةً دون موافقة أحد عليها.",
  "A manager approves publishing times; you can see the plan here.":
    "الموافقة على مواعيد النشر من صلاحية المدير؛ ويمكنك الاطلاع على الخطة هنا.",
  "{client}'s publishing times are scheduled at once: nobody approves them first. Turn on \"{setting}\" in the client's settings to review them here.":
    "مواعيد نشر {client} تُجدول مباشرةً دون موافقة أحد. لمراجعتها هنا فعِّل «{setting}» في إعدادات العميل.",
  "The {count} times below were suggested before it was turned off and still wait for a manager.": {
    one: "الموعد أدناه اقتُرح قبل إيقاف هذا الإعداد، وما زال ينتظر المدير.",
    two: "الموعدان أدناه اقتُرحا قبل إيقاف هذا الإعداد، وما زالا ينتظران المدير.",
    few: "المواعيد أدناه ({count}) اقتُرحت قبل إيقاف هذا الإعداد، وما زالت تنتظر المدير.",
    many: "المواعيد أدناه ({count}) اقتُرحت قبل إيقاف هذا الإعداد، وما زالت تنتظر المدير.",
    other: "المواعيد أدناه ({count}) اقتُرحت قبل إيقاف هذا الإعداد، وما زالت تنتظر المدير.",
  },
  "Open the setting": "فتح الإعداد",
  "Times are in {timezone}, the client's time zone.":
    "المواعيد بتوقيت {timezone}، وهو توقيت العميل.",
  "Nothing is waiting. Once a post's content is approved, the Publisher's times for it show up here.":
    "لا شيء في الانتظار. بعد الموافقة على محتوى أي منشور تظهر هنا المواعيد التي يقترحها مسؤول النشر له.",
  "Nothing waits here for this client: its times are scheduled at once.":
    "لا شيء ينتظر هنا لهذا العميل: مواعيده تُجدول مباشرةً.",
  "Times approved here, or scheduled at once by the client's setting. A post put on a day from the calendar shows on the calendar.":
    "مواعيد تمت الموافقة عليها هنا، أو جُدولت مباشرةً حسب إعداد العميل. أما المنشور الذي وُضع في يوم من التقويم فيظهر في التقويم.",
  "No approved times to come, and none went out in the last 7 days.":
    "لا مواعيد قادمة تمت الموافقة عليها، ولم يُنشر شيء في آخر 7 أيام.",

  // A suggested time
  "{post} on {platform}, {time}": "{post} على {platform}، {time}",
  "{post} on {platform}": "{post} على {platform}",
  "Why this time": "سبب اختيار الموعد",
  "How sure": "مدى الثقة",
  "High confidence": "ثقة عالية",
  "Medium confidence": "ثقة متوسطة",
  "Low confidence": "ثقة منخفضة",
  "Suggested by the Publisher": "من اقتراح مسؤول النشر",
  "The optimizer's best hour (the Publisher didn't pick one)":
    "أفضل ساعة حسب النظام (لم يختر مسؤول النشر موعدًا)",
  "Chosen by {name}": "من اختيار {name}",
  "Chosen by a teammate": "من اختيار أحد أعضاء الفريق",
  "Approve {post} on {platform} at {time}": "الموافقة على {post} على {platform} في {time}",
  "This time is too soon or has already passed: change it to a later time before it can be approved.":
    "هذا الموعد قريب جدًا أو فات بالفعل: غيِّره إلى موعد لاحق لتمكن الموافقة عليه.",
  "{post} · {platform}: version {version}": "{post} · {platform}: النسخة {version}",
  "{where}: the time wasn't changed": "{where}: لم يتغيّر الموعد",
  "The time you were changing ({where}) isn't waiting any more: someone else changed or approved it, or its post changed. The list shows where it stands now.":
    "الموعد الذي كنت تغيّره ({where}) لم يعد في الانتظار: إما أن شخصًا آخر غيّره أو وافق عليه، أو أن منشوره تغيّر. تعرض القائمة وضعه الآن.",

  // An approved time, and where its post stands
  "Approved by {name}": "تمت الموافقة من {name}",
  "Approved by a former teammate": "تمت الموافقة من عضو سابق في الفريق",
  "Scheduled at once by the client's setting (it didn't ask for approval then)":
    "جُدول مباشرةً حسب إعداد العميل (لم يكن يطلب الموافقة حينها)",
  "Scheduled at once by the client's setting for {time}, moved on the calendar since":
    "جُدول مباشرةً حسب إعداد العميل في {time}، ثم نُقل من التقويم",
  "Approved by {name} for {time}, moved on the calendar since":
    "تمت الموافقة من {name} على موعد {time}، ثم نُقل من التقويم",
  "Approved by a former teammate for {time}, moved on the calendar since":
    "تمت الموافقة من عضو سابق في الفريق على موعد {time}، ثم نُقل من التقويم",
  "Time passed": "فات الموعد",
  "its slot has passed: the calendar shows how it went out.": "فات موعده: يعرض التقويم كيف نُشر.",
  "a test run: its time came and nothing was posted.": "نشر تجريبي: حان موعده ولم يُنشر شيء.",
  "it went out.": "تم نشره.",
  "publishing failed: open it on the calendar to retry.":
    "تعذّر النشر: افتحه في التقويم لإعادة المحاولة.",
  "its publishing was called off.": "أُلغي نشره.",
  Late: "متأخر",
  "it should have gone out at its time, and publishing hasn't picked it up.":
    "كان يجب أن يُنشر في موعده، ولم يبدأ نشره بعد.",

  // Approving one time or many
  "Approved: scheduled for {time} ({timezone})": "تمت الموافقة: مجدول في {time} ({timezone})",
  "Approved: scheduled": "تمت الموافقة والجدولة",
  "It was already approved.": "سبقت الموافقة عليه.",
  "It wasn't approved.": "لم تتم الموافقة عليه.",
  "A suggested time wasn't approved: {message}": "لم تتم الموافقة على موعد مقترح: {message}",
  "A suggested time wasn't approved: no reason was given.":
    "لم تتم الموافقة على موعد مقترح، ولم يُذكر السبب.",
  "{post} on {platform}, {time} (version {version}) wasn't approved: {message}":
    "لم تتم الموافقة على {post} على {platform}، {time} (النسخة {version}): {message}",
  "{post} on {platform}, {time} (version {version}) wasn't approved: no reason was given.":
    "لم تتم الموافقة على {post} على {platform}، {time} (النسخة {version})، ولم يُذكر السبب.",
  "{count} times approved": {
    one: "تمت الموافقة على موعد واحد",
    two: "تمت الموافقة على موعدين",
    few: "تمت الموافقة على {count} مواعيد",
    many: "تمت الموافقة على {count} موعدًا",
    other: "تمت الموافقة على {count} موعد",
  },
  "{count} were already approved": {
    one: "سبقت الموافقة على موعد واحد",
    two: "سبقت الموافقة على موعدين",
    few: "سبقت الموافقة على {count} مواعيد",
    many: "سبقت الموافقة على {count} موعدًا",
    other: "سبقت الموافقة على {count} موعد",
  },
  "{count} times not approved": {
    one: "لم تتم الموافقة على موعد واحد",
    two: "لم تتم الموافقة على موعدين",
    few: "لم تتم الموافقة على {count} مواعيد",
    many: "لم تتم الموافقة على {count} موعدًا",
    other: "لم تتم الموافقة على {count} موعد",
  },
  "Nothing to approve": "لا شيء بانتظار الموافقة",
  "The one not approved says why.": "السبب مذكور عند الموعد نفسه.",
  "Each one not approved says why.": "السبب مذكور عند كل موعد لم تتم الموافقة عليه.",
  "The posts are scheduled. The checks at publishing time still decide at the slot.":
    "تمت جدولة المنشورات. وتبقى الكلمة الأخيرة للفحوص التي تُجرى وقت النشر.",
  "Nothing changed.": "لم يتغيّر شيء.",
  "Nothing was approved": "لم تتم الموافقة على شيء",
  "The answer didn't come back": "لم يصل الرد",
  "Some of these times may have been approved. The list now shows where each one stands.":
    "ربما تمت الموافقة على بعض هذه المواعيد. تعرض القائمة الآن وضع كل منها.",

  // The checks beside the plan
  "Publishing checks": "فحوص النشر",
  "In review": "قيد المراجعة",
  "Waiting for a time": "بانتظار موعد",
  Out: "تم نشرها",
  "Client approval": "موافقة العميل",
  Off: "غير مفعَّل",
  "The client doesn't approve posts by link before they are scheduled.":
    "لا يُطلب من العميل أن يوافق على المنشورات عبر رابط قبل جدولتها.",
  "Nothing owed": "لا موافقات متبقية",
  "The client approves each post by link first.": "يوافق العميل أولًا على كل منشور عبر رابط.",
  "{count} waiting": "{count} في الانتظار",
  "The client approves each post by link first: {count} posts wait for them.": {
    one: "يوافق العميل أولًا على كل منشور عبر رابط: منشور واحد بانتظاره.",
    two: "يوافق العميل أولًا على كل منشور عبر رابط: منشوران بانتظاره.",
    few: "يوافق العميل أولًا على كل منشور عبر رابط: {count} منشورات بانتظاره.",
    many: "يوافق العميل أولًا على كل منشور عبر رابط: {count} منشورًا بانتظاره.",
    other: "يوافق العميل أولًا على كل منشور عبر رابط: {count} منشور بانتظاره.",
  },
  "No platform is in this plan yet.": "لا توجد منصات في هذه الخطة بعد.",
  "Publishing accounts": "حسابات النشر",
  "The client's accounts": "حسابات العميل",
  "The {platform} account": "حساب {platform}",
  "Publishes through {account}.": "النشر عبر {account}.",
  "A {platform} account is connected.": "حساب {platform} مربوط.",
  "No account": "لا يوجد حساب",
  "Nothing is connected for {platform}: posts there go out as a test, never really published.":
    "لا يوجد حساب مربوط على {platform}: منشوراتها تجريبية ولا تُنشر فعليًا.",
  "Choose one": "بحاجة إلى اختيار",
  "Several {platform} accounts are connected and none is chosen to publish through.":
    "عدة حسابات مربوطة على {platform}، ولم يُحدَّد أيها للنشر.",
  Reconnect: "بحاجة إلى إعادة الربط",
  "{account}'s access ran out or was taken back: reconnect it before the slot.":
    "صلاحية الوصول إلى {account} انتهت أو سُحبت: أعد الربط قبل الموعد.",
  "Needs a look": "بحاجة إلى مراجعة",
  "{account} reported a problem: check it before the slot.":
    "ظهرت مشكلة في {account}: تحقّق منها قبل الموعد.",
  "Live##mode": "نشر فعلي",
  "Approving a time doesn't skip the checks at publishing time: the post, its account and the platform's rules are checked again at the slot.":
    "الموافقة على الموعد لا تُغني عن الفحوص وقت النشر: يُفحص المنشور وحسابه وقواعد المنصة من جديد عند حلول الموعد.",

  // Home
  "Your work, at a glance": "عملك في لمحة",
  "Pick up the next decision or start a new request for a client.":
    "تابع القرار التالي أو ابدأ طلبًا جديدًا لعميل.",
  "Loading your work": "جارٍ تحميل عملك",
  "Ask for something": "طلب جديد",
  "Describe a post, an image or a video in Brief, in your own words.":
    "صف في البريف بكلماتك ما تريده: منشورًا أو صورة أو فيديو.",
  "Plan##verb": "تخطيط",
  "Start a campaign": "بدء حملة",
  "Start<span> a campaign</span>": "بدء<span> حملة</span>",
  "Describe the goal. You get a plan to read before the work is made.":
    "صف الهدف، وتصلك خطة تقرؤها قبل أن يبدأ التنفيذ.",
  Continue: "متابعة",
  "{count} posts need your review": {
    one: "منشور واحد بانتظار مراجعتك",
    two: "منشوران بانتظار مراجعتك",
    few: "{count} منشورات بانتظار مراجعتك",
    many: "{count} منشورًا بانتظار مراجعتك",
    other: "{count} منشور بانتظار مراجعتك",
  },
  "Review in EnmoLab": "المراجعة في إنمو لاب",
  "plan v{version}": "الخطة، النسخة {version}",
  "A plan is waiting for you": "خطة بانتظارك",
  "A plan is waiting for a manager": "خطة بانتظار المدير",
  "Open the plan": "فتح الخطة",
  "Nothing is waiting on you": "لا شيء بانتظارك",
  "New work shows up here the moment it needs your decision.":
    "يظهر العمل الجديد هنا فور حاجته إلى قرارك.",
  "Your tasks": "مهامك",
  "See all {count} open": "كل المهام المفتوحة ({count})",
  "Nothing on your list for {client}. A task a teammate gives you shows up here.":
    "لا شيء في قائمتك لصالح {client}. تظهر هنا أي مهمة يسندها إليك أحد أعضاء الفريق.",
  "Nothing on your list. A task a teammate gives you shows up here.":
    "لا شيء في قائمتك. تظهر هنا أي مهمة يسندها إليك أحد أعضاء الفريق.",
  "Your projects": "مشاريعك",
  "All {count} of yours": "كل مشاريعك ({count})",
  "Nothing late and no next step in the next two weeks.":
    "لا شيء متأخر، ولا خطوات قادمة خلال الأسبوعين المقبلين.",
  "Client projects": "مشاريع العملاء",
  "Show all clients": "عرض كل العملاء",
  "Add client": "إضافة عميل",
  "Recent work": "أحدث الأعمال",
  "Nothing yet. What you ask for in Brief shows up here.":
    "لا شيء بعد. يظهر هنا ما تطلبه في البريف.",
  "Add your first client": "إضافة أول عميل",
  "Everything in ENMO OS is made for a client: its briefs, its content, its calendar and its results. Give the client a name to begin.":
    "كل ما في ENMO OS يُصنع لعميل: البريفات والمحتوى والتقويم والنتائج. ابدأ بإدخال اسم العميل.",

  // Overview: the numbers at the top
  "Active clients": "العملاء النشطون",
  "Waiting for you": "بانتظارك",
  "Posts to approve": "منشورات للموافقة",
  "Scheduled · 7 days": "المجدول · 7 أيام",
  "{count} more planned, not scheduled yet": {
    one: "وواحد آخر مخطَّط ولم يُجدول بعد",
    two: "واثنان آخران مخطَّطان ولم يُجدولا بعد",
    few: "و{count} أخرى مخطَّطة ولم تُجدول بعد",
    many: "و{count} أخرى مخطَّطة ولم تُجدول بعد",
    other: "و{count} أخرى مخطَّطة ولم تُجدول بعد",
  },
  "Publishing slots": "مواعيد نشر",
  "Videos and images": "فيديوهات وصور",
  "Nothing rendering": "لا شيء قيد التوليد",
  "Couldn't load. Refresh to try again.": "تعذّر التحميل. حدّث الصفحة للمحاولة من جديد.",
  "Tokens today": "توكن اليوم",
  "Daily token budget": "حصة التوكن اليومية",
  "{used} of {cap} tokens used today": "استُخدم اليوم {used} من أصل {cap} توكن",
  "{tokens} left": "المتبقي {tokens}",
  "resets {time} UTC": "تتجدد الحصة الساعة {time} بتوقيت UTC",
  "{count} tasks wait for the reset": {
    one: "مهمة واحدة بانتظار تجدد الحصة",
    two: "مهمتان بانتظار تجدد الحصة",
    few: "{count} مهام بانتظار تجدد الحصة",
    many: "{count} مهمة بانتظار تجدد الحصة",
    other: "{count} مهمة بانتظار تجدد الحصة",
  },

  // Overview: the clients, and the campaigns not on the board yet
  "Loading the Overview": "جارٍ تحميل النظرة العامة",
  "Clients at a glance": "لمحة عن العملاء",
  "Loading client status": "جارٍ تحميل حالة العملاء",
  "No clients yet. <link>Add the first one</link>":
    "لا يوجد عملاء بعد. <link>إضافة أول عميل</link>",
  "No clients yet. An admin or manager adds them.":
    "لا يوجد عملاء بعد. إضافتهم من صلاحية المشرف أو المدير.",
  "{count} questions for you": {
    one: "سؤال واحد لك",
    two: "سؤالان لك",
    few: "{count} أسئلة لك",
    many: "{count} سؤالًا لك",
    other: "{count} سؤال لك",
  },
  "{count} failed or stuck": {
    one: "واحد تعذّر أو توقّف",
    two: "اثنان تعذّرا أو توقّفا",
    other: "{count} تعذّرت أو توقّفت",
  },
  "{count} held": { one: "واحد معلَّق", two: "اثنان معلَّقان", other: "{count} معلَّقة" },
  "{count} approved, not scheduled": {
    one: "واحد تمت الموافقة عليه ولم يُجدول",
    two: "اثنان تمت الموافقة عليهما ولم يُجدولا",
    other: "{count} تمت الموافقة عليها ولم تُجدول",
  },
  "{count} to approve": {
    one: "واحد بانتظار موافقتك",
    two: "اثنان بانتظار موافقتك",
    other: "{count} بانتظار موافقتك",
  },
  "{count} scheduled this week": {
    one: "واحد مجدول هذا الأسبوع",
    two: "اثنان مجدولان هذا الأسبوع",
    other: "{count} مجدولة هذا الأسبوع",
  },
  "All quiet": "لا جديد",
  "{client} shortcuts": "اختصارات {client}",
  Lab: "إنمو لاب",
  "Not on the board yet": "لم تظهر على اللوحة بعد",
  "{count} campaigns in briefing or planning": {
    one: "حملة واحدة قيد كتابة البريف أو التخطيط",
    two: "حملتان قيد كتابة البريف أو التخطيط",
    few: "{count} حملات قيد كتابة البريف أو التخطيط",
    many: "{count} حملة قيد كتابة البريف أو التخطيط",
    other: "{count} حملة قيد كتابة البريف أو التخطيط",
  },
  "No client picked yet": "لم يُحدَّد العميل بعد",
  "Brief failed": "تعذّر إعداد البريف",
  "Plan failed": "تعذّر إعداد الخطة",
  "Plan to approve": "خطة للموافقة",
  "Question for you": "سؤال لك",
  "No active clients ({count} archived).": "لا يوجد عملاء نشطون (المؤرشفون: {count}).",
  "Add a client from its discovery questionnaire, then write its first brief.":
    "أضف عميلًا من إجاباته في استبيان الاستكشاف، ثم اكتب أول بريف له.",
  "No campaigns for {client} yet.": "لا توجد حملات لصالح {client} بعد.",
  "No campaigns yet.": "لا توجد حملات بعد.",
  "Write a brief. The Manager plans the campaign, and nothing is made until you approve the plan.":
    "اكتب بريفًا. يخطط المدير للحملة، ولا يُنتَج شيء قبل موافقتك على الخطة.",

  // How the server runs, and what it used
  "Everything runs for real: Claude writes, the visual provider renders, and posts go live on the connected accounts.":
    "كل شيء يعمل فعليًا: يكتب Claude، ويولّد مزوّد الصور والفيديو، وتُنشر المنشورات على الحسابات المربوطة.",
  "Test mode: what you see here doesn't reach a real client account.":
    "وضع التجربة: ما تراه هنا لا يصل إلى حساب أي عميل حقيقي.",
  "The server didn't say how it runs. <link>Check Developer, Status</link>":
    "لم يوضّح الخادم طريقة عمله. <link>راجع «الحالة» في صفحة المطوّر</link>",
  "The server didn't say how it runs. Tell an admin.":
    "لم يوضّح الخادم طريقة عمله. أبلغ أحد المشرفين.",
  "Last {count} days": {
    one: "آخر يوم",
    two: "آخر يومين",
    few: "آخر {count} أيام",
    many: "آخر {count} يومًا",
    other: "آخر {count} يوم",
  },
  "Usage couldn't be read. Refresh to try again.":
    "تعذّرت قراءة الاستخدام. حدّث الصفحة للمحاولة من جديد.",
  "Nothing has run in this period. Agent runs, renders, transcripts and published posts are counted here as they happen.":
    "لم يُشغَّل شيء في هذه الفترة. يُحتسب هنا أولًا بأول تشغيل الوكلاء والتوليد وتفريغ الكلام والمنشورات.",
  "What this would cost at list prices; a test run bills nothing":
    "ما كان سيكلّفه هذا بالأسعار المعلنة؛ التشغيل التجريبي لا يُحتسب عليه شيء",
  "Estimate at list prices": "تقدير بالأسعار المعلنة",
  "under $0.01": "أقل من 0.01 دولار",
  "{number} runs": "مرات التشغيل: {number}",
  "{number} input tokens": "توكن الإدخال: {number}",
  "{number} output tokens": "توكن الإخراج: {number}",
  "{number} cached tokens read": "توكن مقروء من الذاكرة المؤقتة: {number}",
  "{number} images": "الصور: {number}",
  "{number} videos": "الفيديوهات: {number}",
  "{number} seconds of video": "ثواني الفيديو: {number}",
  "{number} transcripts": "مرات تفريغ الكلام: {number}",
  "{number} minutes of audio": "دقائق الصوت: {number}",
  "{number} clips rendered": "المقاطع المولَّدة: {number}",
  "{number} posts published": "ما تم نشره: {number}",
  "About {amount} billed for agent runs at list prices.":
    "تكلفة تشغيل الوكلاء نحو {amount} بالأسعار المعلنة.",
  "Test runs, in brackets, bill nothing and are left out.":
    "ما بين قوسين تشغيل تجريبي لا يُحتسب عليه شيء، ولا يدخل في المجموع.",
  "This is ENMO OS's own count: renders, transcripts and anything a provider prices its own way show on that provider's invoice.":
    "هذا إحصاء ENMO OS نفسه: أما التوليد وتفريغ الكلام وكل ما يسعّره المزوّد بطريقته فيظهر في فاتورة المزوّد.",

  // Alerts
  Alerts: "التنبيهات",
  "Alerts couldn't load: {message}": "تعذّر تحميل التنبيهات: {message}",
  "Checking what needs a human…": "جارٍ التحقّق مما يحتاج إلى شخص…",
  "All clear. No failures, stuck work, held posts or unusual results to act on.":
    "كل شيء على ما يرام: لا أعطال ولا أعمال متوقفة ولا منشورات معلَّقة ولا نتائج غير معتادة.",
  "Today's token budget is spent ({used}/{cap}). {count} tasks wait for the reset at UTC midnight.":
    {
      one: "نفدت حصة التوكن لهذا اليوم ({used} من {cap}). مهمة واحدة بانتظار تجددها عند منتصف الليل بتوقيت UTC.",
      two: "نفدت حصة التوكن لهذا اليوم ({used} من {cap}). مهمتان بانتظار تجددها عند منتصف الليل بتوقيت UTC.",
      few: "نفدت حصة التوكن لهذا اليوم ({used} من {cap}). {count} مهام بانتظار تجددها عند منتصف الليل بتوقيت UTC.",
      many: "نفدت حصة التوكن لهذا اليوم ({used} من {cap}). {count} مهمة بانتظار تجددها عند منتصف الليل بتوقيت UTC.",
      other:
        "نفدت حصة التوكن لهذا اليوم ({used} من {cap}). {count} مهمة بانتظار تجددها عند منتصف الليل بتوقيت UTC.",
    },
  "Today's token budget is spent ({used}/{cap}).": "نفدت حصة التوكن لهذا اليوم ({used} من {cap}).",
  "{tokens} tokens left today. {count} tasks wait for the reset at UTC midnight.": {
    one: "المتبقي من توكن اليوم {tokens}. مهمة واحدة بانتظار تجدد الحصة عند منتصف الليل بتوقيت UTC.",
    two: "المتبقي من توكن اليوم {tokens}. مهمتان بانتظار تجدد الحصة عند منتصف الليل بتوقيت UTC.",
    few: "المتبقي من توكن اليوم {tokens}. {count} مهام بانتظار تجدد الحصة عند منتصف الليل بتوقيت UTC.",
    many: "المتبقي من توكن اليوم {tokens}. {count} مهمة بانتظار تجدد الحصة عند منتصف الليل بتوقيت UTC.",
    other:
      "المتبقي من توكن اليوم {tokens}. {count} مهمة بانتظار تجدد الحصة عند منتصف الليل بتوقيت UTC.",
  },
  "{tokens} tokens left today.": "المتبقي من توكن اليوم {tokens}.",
  Stuck: "متوقف",
  "Needs your input": "بحاجة إلى ردّك",
  Held: "معلَّق",
  Account: "الحساب",
  "Below its usual": "أقل من المعتاد",
  "Beating its usual": "أعلى من المعتاد",
  "Open thread": "فتح المحادثة",
  "Open calendar": "فتح التقويم",
  "Open approvals": "فتح الموافقات",
  "Open client": "فتح صفحة العميل",
  "Open results": "فتح النتائج",
  "Open EnmoLab": "فتح إنمو لاب",
  "Run the weekly analysis of the week of {weekOf} again": "إعادة التحليل الأسبوعي لأسبوع {weekOf}",
  "The analysis didn't run": "لم يبدأ التحليل",
  "Asking…": "جارٍ الطلب…",
  "Retry analysis": "إعادة التحليل",

  // Whether live updates flow
  "Live##connection": "متصل",
  Connecting: "جارٍ الاتصال",
  Reconnecting: "جارٍ إعادة الاتصال",
  "Live updates: live": "التحديثات المباشرة: متصلة",
  "Live updates: connecting": "التحديثات المباشرة: جارٍ الاتصال",
  "Live updates: reconnecting": "التحديثات المباشرة: جارٍ إعادة الاتصال",
  "Live updates dropped; reconnecting. What you see may be a little behind.":
    "انقطعت التحديثات المباشرة، وجارٍ إعادة الاتصال. قد يكون ما تراه متأخرًا قليلًا.",

  // Growth: the four tiles
  Growth: "النمو",
  "Loading growth": "جارٍ تحميل أرقام النمو",
  "{count} d": "{count} يوم",
  "{count} h": "{count} س",
  "{count} min": "{count} د",
  "{count} hours": {
    one: "ساعة واحدة",
    two: "ساعتان",
    few: "{count} ساعات",
    many: "{count} ساعة",
    other: "{count} ساعة",
  },
  "{count} minutes": {
    one: "دقيقة واحدة",
    two: "دقيقتان",
    few: "{count} دقائق",
    many: "{count} دقيقة",
    other: "{count} دقيقة",
  },
  "not measured yet": "لم يُقَس بعد",
  "Brief → Live": "من البريف إلى النشر",
  "On target": "ضمن الهدف",
  "Target < {hours} h": "الهدف: أقل من {hours} س",
  "Median over {count} campaigns, brief to last post live.": {
    one: "مدة حملة واحدة، من البريف حتى نشر آخر منشور.",
    two: "وسيط المدة في حملتين، من البريف حتى نشر آخر منشور.",
    few: "وسيط المدة في {count} حملات، من البريف حتى نشر آخر منشور.",
    many: "وسيط المدة في {count} حملة، من البريف حتى نشر آخر منشور.",
    other: "وسيط المدة في {count} حملة، من البريف حتى نشر آخر منشور.",
  },
  "No campaign is fully live yet.": "لم تُنشر أي حملة بالكامل بعد.",
  "Brief → Ready": "من البريف إلى الجاهزية",
  "Median over {count} campaigns, brief to every post approved and slotted.": {
    one: "مدة حملة واحدة، من البريف حتى الموافقة على كل المنشورات وتحديد مواعيدها.",
    two: "وسيط المدة في حملتين، من البريف حتى الموافقة على كل المنشورات وتحديد مواعيدها.",
    few: "وسيط المدة في {count} حملات، من البريف حتى الموافقة على كل المنشورات وتحديد مواعيدها.",
    many: "وسيط المدة في {count} حملة، من البريف حتى الموافقة على كل المنشورات وتحديد مواعيدها.",
    other: "وسيط المدة في {count} حملة، من البريف حتى الموافقة على كل المنشورات وتحديد مواعيدها.",
  },
  "No campaign is fully approved yet.": "لم تتم الموافقة على أي حملة بالكامل بعد.",
  "Approval pass rate": "نسبة القبول من أول مرة",
  "{percent} of approved posts": "{percent} من المنشورات التي تمت الموافقة عليها",
  "Approved in round 1 with no edits, of {count} approved posts.": {
    one: "قُبلت من الجولة الأولى دون تعديل، من أصل منشور واحد تمت الموافقة عليه.",
    two: "قُبلت من الجولة الأولى دون تعديل، من أصل منشورين تمت الموافقة عليهما.",
    few: "قُبلت من الجولة الأولى دون تعديل، من أصل {count} منشورات تمت الموافقة عليها.",
    many: "قُبلت من الجولة الأولى دون تعديل، من أصل {count} منشورًا تمت الموافقة عليها.",
    other: "قُبلت من الجولة الأولى دون تعديل، من أصل {count} منشور تمت الموافقة عليها.",
  },
  "No post has been approved yet.": "لم تتم الموافقة على أي منشور بعد.",
  "Hours saved": "الساعات الموفَّرة",
  "about {count} hours, an estimate": {
    one: "نحو ساعة واحدة، وهذا تقدير",
    two: "نحو ساعتين، وهذا تقدير",
    few: "نحو {count} ساعات، وهذا تقدير",
    many: "نحو {count} ساعة، وهذا تقدير",
    other: "نحو {count} ساعة، وهذا تقدير",
  },
  "An estimate: {entries} by hand, less {count} minutes of review per approval round.": {
    one: "تقدير: الوقت اللازم يدويًا ({entries})، ناقص دقيقة مراجعة عن كل جولة موافقة.",
    two: "تقدير: الوقت اللازم يدويًا ({entries})، ناقص دقيقتي مراجعة عن كل جولة موافقة.",
    few: "تقدير: الوقت اللازم يدويًا ({entries})، ناقص {count} دقائق مراجعة عن كل جولة موافقة.",
    many: "تقدير: الوقت اللازم يدويًا ({entries})، ناقص {count} دقيقة مراجعة عن كل جولة موافقة.",
    other: "تقدير: الوقت اللازم يدويًا ({entries})، ناقص {count} دقيقة مراجعة عن كل جولة موافقة.",
  },
  "reel {hours} h": "ريل {hours} س",
  "tiktok {hours} h": "تيك توك {hours} س",
  "carousel {hours} h": "كاروسيل {hours} س",
  "static {hours} h": "صورة ثابتة {hours} س",
  "story {hours} h": "ستوري {hours} س",
  "Counts live and scored posts against making them by hand.":
    "تُقارن المنشورات التي نُشرت أو قُيِّمت بالوقت اللازم لإنجازها يدويًا.",

  // Growth: the weekly score and its chart
  "Engagement vs baseline": "التفاعل مقارنةً بالمعتاد",
  "Scores arrive 72 hours after a post goes live.": "يظهر التقييم بعد 72 ساعة من نشر المنشور.",
  "Week of {week} · no scored posts": "أسبوع {week} · لا منشورات مقيَّمة",
  "Week of {week} · {count} scored posts · {rate} against {baseline}": {
    one: "أسبوع {week} · منشور واحد مقيَّم · {rate} مقابل {baseline}",
    two: "أسبوع {week} · منشوران مقيَّمان · {rate} مقابل {baseline}",
    few: "أسبوع {week} · {count} منشورات مقيَّمة · {rate} مقابل {baseline}",
    many: "أسبوع {week} · {count} منشورًا مقيَّمًا · {rate} مقابل {baseline}",
    other: "أسبوع {week} · {count} منشور مقيَّم · {rate} مقابل {baseline}",
  },
  "+{percent}% since {week}": "ارتفاع {percent}% منذ {week}",
  "−{percent}% since {week}": "انخفاض {percent}% منذ {week}",
  Baselines: "المعدّلات المعتادة",
  "{platform} baseline {rate} ({source})": "المعتاد على {platform}: {rate} ({source})",
  "platform history": "من سجل الحساب على المنصة",
  "ENMO history": "من منشورات ENMO السابقة",
  "default benchmark": "قيمة مرجعية افتراضية",
  Baseline: "المعتاد",
  "Mean score of the week's posts": "متوسط تقييم منشورات الأسبوع",
  "Baseline: the account's ordinary post (1×)": "المعتاد: منشور عادي لهذا الحساب (⁦1×⁩)",
  "Weekly mean score against the baseline": "متوسط التقييم الأسبوعي مقارنةً بالمعتاد",
  "Week of": "الأسبوع",
  "Mean score": "متوسط التقييم",
  "Engagement rate": "معدّل التفاعل",
  "Baseline rate": "المعدّل المعتاد",
  "Scored posts": "المنشورات المقيَّمة",
  "Weekly mean score against the account baseline ({baseline}): no scored weeks yet.":
    "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): لا أسابيع مقيَّمة بعد.",
  "Weekly mean score against the account baseline ({baseline}): {score} in the week of {week}, the only scored week so far.":
    "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {score} في أسبوع {week}، وهو الأسبوع الوحيد المقيَّم حتى الآن.",
  "Weekly mean score against the account baseline ({baseline}): {first} in the week of {firstWeek}, {last} in the week of {lastWeek}; it held level over {count} scored weeks.":
    {
      two: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ بقي ثابتًا خلال أسبوعين مقيَّمين.",
      few: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ بقي ثابتًا خلال {count} أسابيع مقيَّمة.",
      many: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ بقي ثابتًا خلال {count} أسبوعًا مقيَّمًا.",
      other:
        "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ بقي ثابتًا خلال {count} أسبوع مقيَّم.",
    },
  "Weekly mean score against the account baseline ({baseline}): {first} in the week of {firstWeek}, {last} in the week of {lastWeek}; it rose {percent}% over {count} scored weeks.":
    {
      two: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ ارتفع {percent}% خلال أسبوعين مقيَّمين.",
      few: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ ارتفع {percent}% خلال {count} أسابيع مقيَّمة.",
      many: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ ارتفع {percent}% خلال {count} أسبوعًا مقيَّمًا.",
      other:
        "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ ارتفع {percent}% خلال {count} أسبوع مقيَّم.",
    },
  "Weekly mean score against the account baseline ({baseline}): {first} in the week of {firstWeek}, {last} in the week of {lastWeek}; it fell {percent}% over {count} scored weeks.":
    {
      two: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ انخفض {percent}% خلال أسبوعين مقيَّمين.",
      few: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ انخفض {percent}% خلال {count} أسابيع مقيَّمة.",
      many: "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ انخفض {percent}% خلال {count} أسبوعًا مقيَّمًا.",
      other:
        "متوسط التقييم الأسبوعي مقارنةً بالمعتاد للحساب ({baseline}): {first} في أسبوع {firstWeek}، و{last} في أسبوع {lastWeek}؛ انخفض {percent}% خلال {count} أسبوع مقيَّم.",
    },

  // Learnings: the feed
  Learnings: "الدروس المستفادة",
  "Loading learnings": "جارٍ تحميل الدروس المستفادة",
  "Learnings, newest first": "الدروس المستفادة، الأحدث أولًا",
  "No learnings yet. Every Monday the Analyst reads the week's scored posts and writes down what worked; the Strategist picks it up in the next brief.":
    "لا دروس مستفادة بعد. كل يوم اثنين يقرأ المحلل منشورات الأسبوع المقيَّمة ويدوّن ما نجح منها، فيأخذ به خبير الاستراتيجية في البريف التالي.",
  "Show older learnings": "عرض دروس أقدم",
  "Learning: {takeaway}": "درس مستفاد: {takeaway}",
  "Week of {week}": "أسبوع {week}",
  "No report": "بلا تقرير",
  New: "جديد",
  "The Analyst's confidence": "مدى ثقة المحلل",
  Claimed: "حسب المحلل",
  Measured: "حسب الأرقام",
  Evidence: "الأدلة",
  "the scores show less than the Analyst claimed": "الأرقام تُظهر أقل مما قاله المحلل",
  "the scores show more than the Analyst claimed": "الأرقام تُظهر أكثر مما قاله المحلل",
  "in {campaign}": "في {campaign}",
  "Not applied yet": "لم يُطبَّق بعد",
  "Not applied": "لم يُطبَّق",
  "The next brief's Strategist sees it.": "يراه خبير الاستراتيجية في البريف التالي.",
  "Post types are the plan's call: weigh it in the next brief.":
    "أنواع المنشورات تحددها الخطة: ضعه في الحسبان عند كتابة البريف التالي.",
  "The scheduler learns posting times from the scores itself.":
    "يتعلّم النظام أوقات النشر من التقييمات بنفسه.",
  "The Strategist doesn't set caption length: weigh it when briefing or editing.":
    "خبير الاستراتيجية لا يحدد طول الكابشن: ضعه في الحسبان عند كتابة البريف أو التعديل.",
  "The Strategist doesn't set hashtags: weigh it when briefing or editing.":
    "خبير الاستراتيجية لا يحدد الهاشتاغات: ضعه في الحسبان عند كتابة البريف أو التعديل.",
  "The Strategist doesn't set scenes: weigh it when briefing or editing.":
    "خبير الاستراتيجية لا يحدد عدد المشاهد: ضعه في الحسبان عند كتابة البريف أو التعديل.",
  "{label} under {value}": "{label}: أقل من {value}",
  "{label} {value} or more": "{label}: {value} أو أكثر",
  "{count} characters": {
    one: "حرف واحد",
    two: "{count} حرف",
    few: "{count} أحرف",
    many: "{count} حرفًا",
    other: "{count} حرف",
  },

  // Learnings: running the analysis now
  "Run the weekly Analyst for {client} now, on the week it would read on Monday":
    "تشغيل التحليل الأسبوعي لصالح {client} الآن، على الأسبوع الذي كان سيُقرأ يوم الاثنين",
  "Run analysis now": "تشغيل التحليل الآن",
  "Analysis written for the week of {week}": "تم تحليل أسبوع {week}",
  "Nothing new stood out this week.": "لم يبرز شيء جديد هذا الأسبوع.",
  "{count} new learnings for the next brief.": {
    one: "درس مستفاد جديد للبريف التالي.",
    two: "درسان مستفادان جديدان للبريف التالي.",
    few: "{count} دروس مستفادة جديدة للبريف التالي.",
    many: "{count} درسًا مستفادًا جديدًا للبريف التالي.",
    other: "{count} درس مستفاد جديد للبريف التالي.",
  },
  "Nothing to analyse for the week of {week}": "لا شيء لتحليله في أسبوع {week}",
  "The Analyst is reading the week of {week}": "المحلل يقرأ أسبوع {week}",
  "New learnings land in this feed once its report is written. A week without enough scored posts yet waits for a later run; a run that fails shows in Alerts.":
    "تظهر الدروس الجديدة هنا بعد كتابة التقرير. الأسبوع الذي لم تكتمل تقييمات منشوراته ينتظر تحليلًا لاحقًا، والتحليل الذي يتعذّر يظهر في التنبيهات.",
  "The Analyst reads the last full week, Monday to Sunday, once its posts have had time to be scored.":
    "يقرأ المحلل آخر أسبوع كامل، من الاثنين إلى الأحد، بعد أن يمر وقت كافٍ لتقييم منشوراته.",
  "There are not enough scored posts yet.": "المنشورات المقيَّمة لا تكفي بعد.",
  "Only {count} posts went live that week; the Analyst needs at least {needed} scored posts, and a post is scored a day or more after it goes live.":
    {
      zero: "لم يُنشر أي منشور في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
      one: "نُشر منشور واحد فقط في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
      two: "نُشر منشوران فقط في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
      other:
        "نُشرت {count} منشورات فقط في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
    },
  "Only {count} posts were scored that week; the Analyst needs at least {needed} scored posts, and a post is scored a day or more after it goes live.":
    {
      zero: "لم يُقيَّم أي منشور في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
      one: "قُيِّم منشور واحد فقط في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
      two: "قُيِّم منشوران فقط في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
      other:
        "قُيِّمت {count} منشورات فقط في ذلك الأسبوع؛ يحتاج المحلل إلى {needed} منشورات مقيَّمة على الأقل، ويُقيَّم المنشور بعد يوم أو أكثر من نشره.",
    },

  // The posts' board
  Pipeline: "مسار المنشورات",
  "Posts per stage": "عدد المنشورات في كل مرحلة",
  "Hide board": "إخفاء اللوحة",
  "Show board": "إظهار اللوحة",
  "{column} column": "عمود {column}",
  "The newest {shown} of {total}; {count} older posts aren't shown.": {
    one: "أحدث {shown} من أصل {total}؛ منشور أقدم لا يظهر.",
    two: "أحدث {shown} من أصل {total}؛ منشوران أقدم لا يظهران.",
    few: "أحدث {shown} من أصل {total}؛ {count} منشورات أقدم لا تظهر.",
    many: "أحدث {shown} من أصل {total}؛ {count} منشورًا أقدم لا تظهر.",
    other: "أحدث {shown} من أصل {total}؛ {count} منشور أقدم لا تظهر.",
  },

  // Media plans: asking for one
  "The Media Buyer drafts how to spend a paid budget on this campaign: the split by platform, audiences, which posts to put money behind and what to test. It is advice only. ENMO OS never connects to an ad account or spends anything: once a manager approves a plan, a person sets it up by hand in each ad account. Whoever asks for a plan can't approve it; someone else does.":
    "يقترح خبير الإعلانات كيفية إنفاق ميزانية مدفوعة على هذه الحملة: توزيعها على المنصات، والجماهير المستهدفة، والمنشورات التي تستحق الترويج، وما يجدر اختباره. هذا اقتراح فقط: لا يتصل ENMO OS بأي حساب إعلاني ولا ينفق شيئًا، وبعد موافقة المدير على الخطة يُعدّها شخص يدويًا في كل حساب إعلاني. من طلب الخطة لا يمكنه الموافقة عليها، بل يوافق عليها شخص آخر.",
  "Ask for a media plan": "طلب خطة إعلانية",
  "Ask for another version": "طلب نسخة أخرى",
  "Ask for a new version": "طلب نسخة جديدة",
  "The plan's amounts add up to exactly this.": "مجموع مبالغ الخطة يساوي هذا الرقم تمامًا.",
  "Use an amount above zero with at most two decimals, up to {max}.":
    "أدخل مبلغًا أكبر من صفر، بخانتين عشريتين على الأكثر، ولا يتجاوز {max}.",
  "What should it take into account?": "ما الذي يجب أن تراعيه الخطة؟",
  "Markets, the goal, limits such as a cap on one platform. Optional.":
    "الأسواق، والهدف، والقيود مثل حد أقصى لمنصة معينة. اختياري.",
  "A version is being drafted. Wait for it.": "نسخة قيد الكتابة. انتظر حتى تجهز.",
  "The approved plan in force": "الخطة المعتمدة حاليًا",
  "Earlier versions ({count})": "النسخ السابقة ({count})",
  "Media plans waiting for approval": "خطط إعلانية بانتظار الموافقة",
  "Open the campaign to read a plan and approve it or ask for changes. Someone other than the person who asked for it approves it.":
    "افتح الحملة لقراءة الخطة ثم الموافقة عليها أو طلب تعديلات. يوافق على الخطة شخص غير الذي طلبها.",
  "{client} · version {version} · {money}": "{client} · النسخة {version} · {money}",
  "asked for by {name}": "بطلب من {name}",

  // Media plans: one version and the decision on it
  Replaced: "مستبدَلة",
  "{money}, asked for by {name}, {time}": "{money}، بطلب من {name}، {time}",
  "Export CSV": "تصدير CSV",
  "This is taking longer than it should. Ask for a new version if it does not appear.":
    "يستغرق هذا وقتًا أطول من المعتاد. اطلب نسخة جديدة إن لم تظهر هذه.",
  "The Media Buyer is drafting this version. It appears here when it is ready.":
    "خبير الإعلانات يكتب هذه النسخة، وتظهر هنا حين تجهز.",
  "This plan could not be drafted.": "تعذّرت كتابة هذه الخطة.",
  "Ask again": "إعادة الطلب",
  "A manager or admin approves media plans.":
    "الموافقة على الخطط الإعلانية من صلاحية المدير أو المشرف.",
  "Approve this plan": "الموافقة على الخطة",
  "The Media Buyer drafts the next version from this, and this version is replaced.":
    "يكتب خبير الإعلانات النسخة التالية بناءً على ملاحظتك، وتحل محل هذه النسخة.",
  "Send feedback": "إرسال الملاحظات",
  "Approved by {name}, {time}. A person now applies it by hand in the ad accounts.":
    "تمت الموافقة من {name}، {time}. بقي أن يطبّقها شخص يدويًا في الحسابات الإعلانية.",
  "Approved by {name}. A person now applies it by hand in the ad accounts.":
    "تمت الموافقة من {name}. بقي أن يطبّقها شخص يدويًا في الحسابات الإعلانية.",
  "a manager": "أحد المديرين",
  "What was asked for": "ما طُلب",

  // Media plans: what a plan says
  "How the budget is split": "توزيع الميزانية",
  Share: "النسبة",
  Runs: "فترة الإعلان",
  Target: "المستهدف",
  Total: "المجموع",
  "{count} times": {
    one: "مرة واحدة",
    two: "مرتان",
    few: "{count} مرات",
    many: "{count} مرة",
    other: "{count} مرة",
  },
  "Platform by platform": "كل منصة على حدة",
  Audiences: "الجماهير المستهدفة",
  Placements: "أماكن الظهور",
  "Posts to put money behind": "منشورات للترويج المدفوع",
  "What to test": "ما يجدر اختباره",
  "on {platform}, {money}": "على {platform}، {money}",
  "What changes:": "ما يتغيّر:",
  "Versions:": "النسخ:",
  "Decided by:": "معيار الحكم:",
  "Ad copy for the boosted posts": "نصوص إعلانات المنشورات المروَّجة",
  "Option {number}.": "الخيار {number}.",
  "What this plan assumes": "افتراضات هذه الخطة",
  "Apply in this account": "التطبيق في هذا الحساب",
  "for {platforms}": "للإعلان على {platforms}",
  "No ad account id is saved for this client's platforms. Add it on <link>{client}'s Connections tab</link> to see it here.":
    "لا يوجد معرّف حساب إعلاني محفوظ لمنصات هذا العميل. أضفه في <link>تبويب الربط لدى {client}</link> ليظهر هنا.",
  "ENMO OS does not connect to ad accounts or spend anything. A person opens the account and sets the approved plan up by hand.":
    "لا يتصل ENMO OS بالحسابات الإعلانية ولا ينفق شيئًا. يفتح شخص الحساب ويُعدّ الخطة المعتمدة يدويًا.",

  // Results: the page and its filters
  "Results shows how each client's published posts did. Add a client and publish for it first.":
    "تعرض النتائج أداء ما نُشر لكل عميل. أضف عميلًا وانشر له أولًا.",
  "How each client's posts did, what needs a look, and the reports that go to the client.":
    "أداء منشورات كل عميل، وما يحتاج منها إلى مراجعة، والتقارير التي تُرسل إلى العميل.",
  "Quick ranges": "فترات سريعة",
  "Last 7 days": "آخر 7 أيام",
  "Last 30 days": "آخر 30 يومًا",
  "Last 90 days": "آخر 90 يومًا",
  From: "من",
  To: "إلى",
  "Loading results": "جارٍ تحميل النتائج",
  "Nothing was published in this range.": "لم يُنشر شيء في هذه الفترة.",
  "{client} had no posts go out {period} ({timezone} time). Pick other days, or wait for the next post.":
    "لم يُنشر أي منشور لصالح {client} في الفترة {period} (بتوقيت {timezone}). اختر أيامًا أخرى أو انتظر المنشور القادم.",
  "{period} · {timezone} time": "{period} · بتوقيت {timezone}",
  "Last measured {time}": "آخر قياس: {time}",
  "Nothing measured yet": "لم يُقَس شيء بعد",

  // Results: the figures
  Totals: "الإجماليات",
  "Posts published": "المنشورات",
  "Posts out": "المنشورات",
  Reach: "الوصول",
  Engagements: "التفاعلات",
  Rate: "معدّل التفاعل",
  "Against usual": "مقارنةً بالمعتاد",
  "Above usual": "أعلى من المعتاد",
  "About usual": "قريب من المعتاد",
  "Below usual": "أقل من المعتاد",
  "Against usual compares a post's engagement rate with this account's usual rate. 1.0× is an ordinary post for the account, 2.0× is twice as engaging as usual.":
    "«مقارنةً بالمعتاد» تقيس معدّل تفاعل المنشور إلى المعدّل المعتاد لهذا الحساب: ⁦1.0×⁩ منشور عادي للحساب، و⁦2.0×⁩ ضعف التفاعل المعتاد.",
  "{count} platform posts measured (a post on two platforms counts twice)": {
    one: "تم قياس منشور واحد (المنشور على منصتين يُحسب مرتين)",
    two: "تم قياس منشورين (المنشور على منصتين يُحسب مرتين)",
    few: "تم قياس {count} منشورات (المنشور على منصتين يُحسب مرتين)",
    many: "تم قياس {count} منشورًا (المنشور على منصتين يُحسب مرتين)",
    other: "تم قياس {count} منشور (المنشور على منصتين يُحسب مرتين)",
  },
  "{measured} of {count} platform posts have numbers so far":
    "المنشورات التي وصلت أرقامها حتى الآن: {measured} من أصل {count}",
  "By platform": "حسب المنصة",
  "By post type": "حسب نوع المنشور",
  "No usual rate yet": "لا معدّل معتاد بعد",
  "Usual {rate}": "المعتاد {rate}",
  "Doing best": "الأفضل أداءً",
  "Doing very well": "أداء ممتاز",
  "Posts need numbers and a usual rate before they can be ranked.":
    "لا يمكن ترتيب المنشورات قبل أن تتوفر أرقامها ومعدّل معتاد للمقارنة.",
  "Nothing is below its usual rate.": "لا شيء أقل من معدّله المعتاد.",
  "Every post": "كل المنشورات",
  Figures: "الأرقام",
  "Numbers from": "مصدر الأرقام",
  "No numbers yet": "لا أرقام بعد",
  "Views not in yet": "المشاهدات غير متوفرة بعد",
  "{number} views": {
    one: "{number} مشاهدة",
    two: "{number} مشاهدة",
    few: "{number} مشاهدات",
    many: "{number} مشاهدة",
    other: "{number} مشاهدة",
  },
  "{count} hours after posting": {
    zero: "بعد أقل من ساعة من النشر",
    one: "بعد ساعة من النشر",
    two: "بعد ساعتين من النشر",
    few: "بعد {count} ساعات من النشر",
    many: "بعد {count} ساعة من النشر",
    other: "بعد {count} ساعة من النشر",
  },
  "{count} days after posting": {
    one: "بعد يوم من النشر",
    two: "بعد يومين من النشر",
    few: "بعد {count} أيام من النشر",
    many: "بعد {count} يومًا من النشر",
    other: "بعد {count} يوم من النشر",
  },
  "measured {time}": "وقت القياس: {time}",

  // Results: test numbers
  "Test run": "نشر تجريبي",
  "Includes test numbers": "تشمل أرقامًا تجريبية",
  "Includes test runs, never really published": "تشمل منشورات تجريبية لم تُنشر فعليًا",
  "{count} platform posts here have test numbers: they were never really published. The totals include them.":
    {
      one: "منشور واحد هنا أرقامه تجريبية: لم يُنشر فعليًا. والإجماليات تشمله.",
      two: "منشوران هنا أرقامهما تجريبية: لم يُنشرا فعليًا. والإجماليات تشملهما.",
      few: "{count} منشورات هنا أرقامها تجريبية: لم تُنشر فعليًا. والإجماليات تشملها.",
      many: "{count} منشورًا هنا أرقامها تجريبية: لم تُنشر فعليًا. والإجماليات تشملها.",
      other: "{count} منشور هنا أرقامها تجريبية: لم تُنشر فعليًا. والإجماليات تشملها.",
    },

  // What we learned
  "The Analyst learns from each client's published posts. Add a client and publish for it first.":
    "يتعلّم المحلل مما نُشر لكل عميل. أضف عميلًا وانشر له أولًا.",
  "{client} / Results": "{client} / النتائج",
  "What the Analyst measured in this client's posts, what it suggests trying next, and the posts it rests on. The suggestions are yours to use or leave.":
    "ما قاسه المحلل في منشورات هذا العميل، وما يقترح تجربته لاحقًا، والمنشورات التي بنى عليها ذلك. لك أن تأخذ بالاقتراحات أو تتركها.",
  "Loading what we learned": "جارٍ تحميل ما تعلّمناه",
  "Nothing learned for {client} yet.": "لا دروس مستفادة لصالح {client} بعد.",
  "Every Monday the Analyst reads the week's scored posts and writes down what worked, with the posts it is based on. Posts are scored a day or more after they go live.":
    "كل يوم اثنين يقرأ المحلل منشورات الأسبوع المقيَّمة ويدوّن ما نجح منها مع المنشورات التي بنى عليها ذلك. يُقيَّم المنشور بعد يوم أو أكثر من نشره.",
  "See the numbers so far": "عرض الأرقام حتى الآن",
  "What was measured": "ما تم قياسه",
  "The scores show": "تُظهر الأرقام",
  "The Analyst claimed": "قال المحلل",
  "How they compare": "المقارنة بينهما",
  "The scores bear the claim out.": "الأرقام تؤكد ما قاله المحلل.",
  "The scores show less than the Analyst claimed.": "الأرقام تُظهر أقل مما قاله المحلل.",
  "The scores show more than the Analyst claimed.": "الأرقام تُظهر أكثر مما قاله المحلل.",
  "What it suggests": "ما يقترحه",
  Suggestion: "الاقتراح",
  "The posts it rests on": "المنشورات التي بُني عليها",
  "The posts it was based on are no longer there.": "المنشورات التي بُني عليها لم تعد موجودة.",
  "Evidence posts": "منشورات الأدلة",
  "Live {day}": "نُشر في {day}",
  "Never went live": "لم يُنشر",
  "Live post": "المنشور على المنصة",
  "Every post behind this learning has test numbers: they were never really published, so this is a rehearsal of the Analyst, not a finding.":
    "كل المنشورات وراء هذا الدرس أرقامها تجريبية: لم تُنشر فعليًا، فهذا تمرين للمحلل وليس نتيجة يُعتمد عليها.",
  "{count} of the {total} posts behind this learning have test numbers: they were never really published.":
    {
      one: "منشور واحد من أصل {total} وراء هذا الدرس أرقامه تجريبية: لم يُنشر فعليًا.",
      two: "منشوران من أصل {total} وراء هذا الدرس أرقامهما تجريبية: لم يُنشرا فعليًا.",
      few: "{count} منشورات من أصل {total} وراء هذا الدرس أرقامها تجريبية: لم تُنشر فعليًا.",
      many: "{count} منشورًا من أصل {total} وراء هذا الدرس أرقامها تجريبية: لم تُنشر فعليًا.",
      other: "{count} منشور من أصل {total} وراء هذا الدرس أرقامها تجريبية: لم تُنشر فعليًا.",
    },
  "Use in a new Brief": "استخدامه في بريف جديد",

  // Reports: the list and how one stands
  Reports: "التقارير",
  "Loading reports": "جارٍ تحميل التقارير",
  "What {client} reads: the numbers and a short summary, on a private link.":
    "ما يقرؤه {client}: الأرقام وملخّص قصير، على رابط خاص.",
  "Make a report for {period}": "إعداد تقرير عن الفترة {period}",
  "Nothing was published in these days, so there is nothing to report yet. Pick other days above.":
    "لم يُنشر شيء في هذه الأيام، فلا شيء للتقرير بعد. اختر أيامًا أخرى أعلاه.",
  "No report for {client} yet. Make one above, or wait: a draft for last month appears in the first days of each month once {client} has had posts published.":
    "لا يوجد تقرير لصالح {client} بعد. أعدّ واحدًا بالزر أعلاه، أو انتظر: بعد أن تُنشر منشورات لصالح {client} تظهر مسودة عن الشهر الماضي في الأيام الأولى من كل شهر.",
  "Building the report": "جارٍ إعداد التقرير",
  "The numbers and summary appear in a moment.": "تظهر الأرقام والملخّص بعد لحظات.",
  "Couldn't make the report": "تعذّر إعداد التقرير",
  Building: "قيد الإعداد",
  "The numbers and summary are being built.": "الأرقام والملخّص قيد الإعداد.",
  "Build failed": "تعذّر الإعداد",
  "Needs a summary": "بحاجة إلى ملخّص",
  "Write the summary before marking the report ready.": "اكتب الملخّص قبل تحديد التقرير كجاهز.",
  "Nothing was published in this period": "لم يُنشر شيء في هذه الفترة",
  "{count} posts · {views} views": {
    one: "منشور واحد · المشاهدات: {views}",
    two: "منشوران · المشاهدات: {views}",
    few: "{count} منشورات · المشاهدات: {views}",
    many: "{count} منشورًا · المشاهدات: {views}",
    other: "{count} منشور · المشاهدات: {views}",
  },

  // Reports: editing one and sending it
  "{period} · {timezone} time · sent {time}": "{period} · بتوقيت {timezone} · أُرسل في {time}",
  Summary: "الملخّص",
  "What {client} reads at the top of the report. Plain paragraphs; separate them with a blank line.":
    "ما يقرؤه {client} في أعلى التقرير. فقرات عادية يفصل بينها سطر فارغ.",
  "Mark ready": "تحديد كجاهز",
  "Marked ready": "أصبح التقرير جاهزًا",
  "Make the link for {client} below and send it.": "أنشئ رابط {client} أدناه ثم أرسله.",
  "Mark as sent": "تحديد كمُرسَل",
  "Marked sent": "تم تحديد التقرير كمُرسَل",
  "Back to draft": "إعادة إلى مسودة",
  "The link shows the client nothing until it is ready again.":
    "لا يعرض الرابط شيئًا للعميل حتى يصبح التقرير جاهزًا من جديد.",
  "Couldn't save the report": "تعذّر حفظ التقرير",
  "Build again": "إعادة الإعداد",
  "Building the report again": "جارٍ إعداد التقرير من جديد",
  "Couldn't build the report": "تعذّر إعداد التقرير",
  "Building again replaces the numbers and the summary, and puts the report back to a draft.":
    "إعادة الإعداد تستبدل الأرقام والملخّص، وتعيد التقرير إلى مسودة.",
  "A manager or admin edits and sends reports.":
    "تعديل التقارير وإرسالها من صلاحية المدير أو المشرف.",
  "The page shows the summary, the numbers and the top posts, and prints cleanly as a PDF. Nothing about the team or other clients is on it.":
    "تعرض الصفحة الملخّص والأرقام وأفضل المنشورات، وتُطبع بشكل نظيف كملف PDF. وليس فيها شيء عن الفريق أو العملاء الآخرين.",
  "Mark the report ready first. A draft shows the client nothing, even through a link.":
    "حدِّد التقرير كجاهز أولًا. المسودة لا تعرض شيئًا للعميل، حتى عبر رابط.",
  "Mark this report as sent?": "هل تريد تحديد هذا التقرير كمُرسَل؟",
  "A sent report can't be edited or built again. Its link keeps working until it expires.":
    "التقرير المُرسَل لا يمكن تعديله ولا إعادة إعداده. ويبقى رابطه يعمل حتى تنتهي صلاحيته.",

  // The report a client opens
  "Print or save as PDF": "طباعة أو حفظ كملف PDF",
  "No posts were published in this period.": "لم تُنشر أي منشورات في هذه الفترة.",
  "Likes, comments, shares and saves": "الإعجابات والتعليقات والمشاركات والحفظ",
  "Against your usual": "مقارنةً بمعدّلك المعتاد",
  "Numbers for {count} of {total} posts were not in yet when this report was made, and are not counted.":
    "لم تصل أرقام بعض المنشورات حتى إعداد هذا التقرير ({count} من أصل {total})، فلم تُحتسب.",
  "Top posts": "أفضل المنشورات",
};

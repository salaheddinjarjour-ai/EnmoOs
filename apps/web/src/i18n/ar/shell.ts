import type { Dictionary } from "../index";

/** The app's frame, sign-in, the team's admin, tasks, projects, contracts and the clients' own pages. */
export const shell: Dictionary = {
  // Roles (i18n/shared.ts).
  "Admin##role": "مشرف",
  "Manager##role": "مدير",
  "Editor##role": "محرّر",

  // Errors said by lib/api.ts.
  "Request failed ({status})": "تعذّر تنفيذ الطلب ({status})",
  "Can't reach the ENMO API. Check your connection.":
    "تعذّر الاتصال بخادم ENMO. تحقق من اتصالك بالإنترنت.",
  "Something went wrong. Try again.": "حدث خطأ ما. أعد المحاولة.",

  // While the session opens (shell/SessionScreens).
  "Opening ENMO OS…": "جارٍ فتح ENMO OS…",
  "The API is out of reach.": "تعذّر الوصول إلى الخادم.",
  "ENMO OS couldn't confirm your session. The API may be waking up; give it a moment and try again.":
    "تعذّر التحقق من جلستك. قد يكون الخادم في طور التشغيل: انتظر لحظة ثم أعد المحاولة.",

  // The top bar, the rail, the phone's bottom bar (lib/nav, lib/context-tools, shell/*).
  "Primary##navigation": "التنقل الرئيسي",
  "ENMO OS home": "الصفحة الرئيسية في ENMO OS",
  More: "المزيد",
  "More places": "أقسام أخرى",
  Workspace: "مساحة العمل",
  Help: "المساعدة",
  Assets: "المواد",
  "{tab} tools": "أدوات {tab}",
  ", {count} waiting on you": "، بانتظارك: {count}",
  "Test mode: nothing is being posted to any account.": "وضع التجربة: لا يُنشر أي شيء على أي حساب.",
  "Use light appearance": "استخدام المظهر الفاتح",
  "Use dark appearance": "استخدام المظهر الداكن",

  // The account menu (shell/UserMenu).
  "Account menu": "قائمة الحساب",
  "Sign out": "تسجيل الخروج",
  "Signing out…": "جارٍ تسجيل الخروج…",
  "Delete my account": "حذف حسابي",
  "Your WhatsApp number": "رقمك على واتساب",
  "Teammates use it to send you tasks and notifications on WhatsApp. Only the team sees it.":
    "يستخدمه الزملاء لإرسال المهام والإشعارات إليك على واتساب. لا يراه أحد خارج الفريق.",
  "With the country code. Saved when you leave the field or press Enter.":
    "مع رمز الدولة. يُحفظ عند الخروج من الحقل أو الضغط على Enter.",

  // The bell (shell/NotificationBell).
  Notifications: "الإشعارات",
  "Notifications, {count} need attention": {
    one: "الإشعارات، واحد بحاجة إلى انتباه",
    two: "الإشعارات، اثنان بحاجة إلى انتباه",
    other: "الإشعارات، {count} بحاجة إلى انتباه",
  },
  "What needs you": "ما ينتظرك",
  "Nothing needs you": "لا شيء بانتظارك",
  "All clear": "كل شيء على ما يرام",
  "Nothing needs you right now. Failed renders, questions from the agents, posts held back or waiting for your approval, changes a client asked for and agreements a client declined show up here.":
    "لا شيء بانتظارك الآن. تظهر هنا عمليات التوليد التي تعذّرت، وأسئلة الوكلاء، والمنشورات الموقوفة أو التي بانتظار موافقتك، والتعديلات التي يطلبها العملاء، والاتفاقيات التي يرفضونها.",
  "Forgot their password": "نسيان كلمة المرور",
  "{person} asked for a reset link": "طلب رابط لكلمة مرور جديدة من {person}",
  "{who} asked for changes": "طلب تعديلات من {who}",
  "{client} declined an agreement": "اتفاقية مرفوضة من {client}",
  "A post waiting for approval": "منشور بانتظار الموافقة",
  "Older than {count} weeks · not counted": {
    one: "أقدم من أسبوع · خارج العدد",
    two: "أقدم من أسبوعين · خارج العدد",
    few: "أقدم من {count} أسابيع · خارج العدد",
    many: "أقدم من {count} أسبوعًا · خارج العدد",
    other: "أقدم من {count} أسبوع · خارج العدد",
  },
  "More rendering in EnmoLab": "المزيد قيد التوليد في إنمو لاب",
  "Dismiss: {what}": "إخفاء: {what}",
  "Dismiss from this browser": "إخفاء من هذا المتصفح",

  // Help (shell/HelpDialog).
  "How ENMO OS works": "كيف يعمل ENMO OS",
  "Four steps, from an idea to a published post.": "أربع خطوات، من الفكرة إلى النشر.",
  "Say what you want in Brief": "كتابة المطلوب في البريف",
  "Pick the client, then type it the way you would tell a colleague. A campaign comes back as a plan to read first.":
    "اختر العميل، ثم اكتب طلبك كما تشرحه لزميل. تصلك الحملة أولًا على شكل خطة تقرؤها.",
  "It lists what will be made, for which platforms and in what order. Ask for a change in the same chat and you get a new version to read.":
    "فيها كل ما سيُنتج، ولأي منصات، وبأي ترتيب. اطلب التعديل في المحادثة نفسها لتصلك نسخة جديدة منها.",
  "Review each piece in EnmoLab": "مراجعة كل عمل في إنمو لاب",
  "Every image, video and post is there. Ask for a change under the piece itself; it updates in place and keeps its older versions.":
    "كل الصور والفيديوهات والمنشورات هناك. اطلب التعديل تحت العمل نفسه، فيتحدّث في مكانه وتبقى نسخه السابقة محفوظة.",
  "Approve, then publish": "الموافقة ثم النشر",
  "Approving a piece says it is ready. Posting it is a separate step on the Calendar, and Results show how it did.":
    "الموافقة تعني أن العمل جاهز. أما نشره فخطوة منفصلة في التقويم، وبعدها تبيّن النتائج كيف كان أداؤه.",
  "The bar at the bottom has the main places, and More has the rest. The tabs under the client's name change with the place you are in.":
    "الأقسام الرئيسية في الشريط السفلي، والبقية في «المزيد». أما التبويبات تحت اسم العميل فتتغيّر حسب القسم المفتوح.",
  "The tabs across the top are the main places. The tools on the right change with the place you are in. For the keyboard shortcuts, close this and press {kbd}.":
    "الأقسام الرئيسية هي التبويبات في الأعلى، والأدوات الجانبية تتغيّر حسب القسم المفتوح. لعرض اختصارات لوحة المفاتيح، أغلق هذه النافذة واضغط {kbd}.",

  // Help with writing a request (shell/HelpDialog). The examples are in the dialects people here
  // write in, one to a pair: Levantine, Egyptian, Levantine, Gulf.
  "The steps": "خطوات العمل",
  "Writing a request": "كتابة الطلب",
  "The clearer the request, the closer the first result.":
    "كلما كان الطلب أوضح، جاءت النتيجة الأولى أقرب إلى ما تريد.",
  "Write the way you talk": "اكتب كما تتكلم",
  "Any dialect, English words in between, even typing mistakes. What counts is what you want, not how you spell it.":
    "بأي لهجة، ومع كلمات إنجليزية بين الكلام، وحتى مع أخطاء الكتابة. المهم ما تريده، لا طريقة كتابته.",
  "Start with what you want made": "ابدأ بما تريد إنتاجه",
  "A picture is made at once. A reel, a post or a carousel is planned first: a small plan starts by itself, a bigger one waits for your approval. When you want movement say “reel” or “video”: a picture never moves.":
    "الصورة تُنفَّذ فورًا. أما الريل والمنشور والكاروسيل فلها خطة أولًا: الخطة الصغيرة تبدأ وحدها، والأكبر تنتظر موافقتك. إن أردت حركة فاكتب «ريل» أو «فيديو»، فالصورة تبقى ثابتة.",
  "Name the product and what must appear": "سمِّ المنتج وما يجب أن يظهر",
  "The product, the price or the offer, the phone number, the branch. Words to be written on the picture go between quotation marks.":
    "المنتج، والسعر أو العرض، ورقم الهاتف، والفرع. وضع الكلمات التي تريدها مكتوبة على الصورة بين «علامتي اقتباس».",
  "Say where and when it is posted": "اذكر أين ومتى يُنشر",
  "Instagram or TikTok, on Thursday or next week. The client's voice, colours and logo are already known: there is no need to repeat them.":
    "إنستغرام أو تيك توك، يوم الخميس أو الأسبوع القادم. أما أسلوب العميل وألوانه وشعاره فمعروفة، ولا داعي لتكرارها.",
  "For a change, say only what changes": "في التعديل، اذكر ما يتغيّر فقط",
  "Everything you don't mention stays as it is.": "كل ما لا تذكره يبقى كما هو.",
  "The same request, vague and clear": "الطلب نفسه، غامضًا ثم واضحًا",
  "Vague##request": "غامض",
  "Clear##request": "واضح",
  "I want a reel for the rolls": "بدي ريل للرولات",
  "I want a 15-second reel about the clear PET rolls. Show the four finishes and end with the WhatsApp number. For Instagram, on Thursday.":
    "بدي ريل 15 ثانية عن رولات PET الشفافة. بيّنوا الأشكال الأربعة، وبالآخر رقم الواتساب. لإنستغرام، يوم الخميس.",
  "It says which rolls, what must be seen, how it ends and when it is posted.":
    "يذكر أي رولات، وماذا يظهر، وكيف ينتهي، ومتى يُنشر.",
  "I need a nice coffee picture": "عايز صورة حلوة للقهوة",
  "I need a picture of an iced latte in a glass on a wooden table, morning light, vertical for a story.":
    "عايز صورة آيس لاتيه في كوباية إزاز على ترابيزة خشب، نور الصبح، طولية عشان الستوري.",
  "The picture is made from these words: the place, the light and the shape.":
    "من هذه الكلمات تُنفَّذ الصورة: المكان والإضاءة والشكل.",
  "I don't like it": "ما عجبتني",
  "The same picture, but closer to the glass and with a beige background.":
    "نفس الصورة، بس قرّب على الكاسة وخلّي الخلفية بيج.",
  "It says what to change, so the rest is kept.": "يذكر ما يتغيّر، فيبقى الباقي كما هو.",
  "Post something about the offer": "نزّلوا شي عن العرض",
  "A four-slide carousel about Friday's offer: 20% off the boxes until the 15th. The last slide says “Order now”.":
    "أبغى كاروسيل 4 شرائح عن عرض الجمعة: خصم 20% على العلب لين يوم 15. وآخر شريحة مكتوب فيها «اطلب الآن».",
  "The offer, its last day and the words on the slide are all there. Nothing is guessed.":
    "العرض وآخر يوم فيه والكلمات المكتوبة على الشريحة كلها مذكورة، فلا شيء متروك للتخمين.",
  "In a hurry? Write it roughly and press “Improve the request” under the message box. You get a clear version to read and change before you send it.":
    "مستعجل؟ اكتب طلبك كيفما كان واضغط «تحسين الطلب» تحت مربع الكتابة. تظهر لك صيغة واضحة تقرؤها وتعدّلها قبل الإرسال.",

  // Keyboard shortcuts (shell/ShortcutsDialog).
  "Keyboard shortcuts": "اختصارات لوحة المفاتيح",
  "They work anywhere except while you are typing.": "تعمل في أي مكان، إلا أثناء الكتابة.",
  "This list": "هذه القائمة",
  "Go to a screen": "الانتقال إلى شاشة",
  "A screen that works on one client opens on the client you are on, so G then L takes Barada Pack’s brief to Barada Pack’s calendar.":
    "الشاشات التي تخص عميلًا واحدًا تُفتح على العميل الحالي: من بريف بردى باك، اضغط G ثم L لفتح تقويم بردى باك.",

  // The jump-to search (shell/CommandPalette, lib/palette).
  "Jump to": "الانتقال إلى",
  "Jump to a client or a screen": "الانتقال إلى عميل أو شاشة",
  "Jump to a client or a screen (Ctrl K)": "الانتقال إلى عميل أو شاشة (Ctrl K)",
  "A client opens on the screen you are on. Type a name, then Enter.":
    "يُفتح العميل على الشاشة الحالية. اكتب الاسم ثم اضغط Enter.",
  "Search clients and screens": "ابحث عن عميل أو شاشة",
  "Loading the clients…": "جارٍ تحميل العملاء…",
  "Nothing matches “{query}”.": "لا نتائج مطابقة: «{query}».",
  "Clients and screens": "العملاء والشاشات",
  "Open on {screen}": "فتح في {screen}",
  "Open the client": "فتح صفحة العميل",
  "Clear the client on {screen}": "عرض كل العملاء في {screen}",
  "G then {key}": "G ثم {key}",

  // Shared controls (components/ui).
  "{count} already listed": {
    one: "موجود في القائمة",
    two: "اثنان موجودان في القائمة",
    other: "{count} موجودة في القائمة",
  },
  "{count} longer than {maxLength} characters":
    "أطول من الحد الأقصى (عدد الأحرف {maxLength}): {count}",
  "Limit of {max} reached": "اكتمل الحد الأقصى ({max})",
  "Remove {entry}": "إزالة {entry}",
  "Copy link": "نسخ الرابط",
  Copied: "تم النسخ",
  "Select it": "انسخه يدويًا",
  "Link copied to the clipboard": "تم نسخ الرابط",
  "Dismiss notification": "إخفاء الإشعار",

  // Signing in (auth/LoginScreen).
  "Internal access for the Enmo team.": "الدخول مخصص لفريق ENMO.",
  Email: "البريد الإلكتروني",
  Password: "كلمة المرور",
  "Enter the email and password for your ENMO account.":
    "اكتب البريد الإلكتروني وكلمة المرور لحسابك في ENMO.",
  "That email and password don't match an active account.":
    "البريد الإلكتروني وكلمة المرور لا يطابقان أي حساب نشط.",
  "New to the team? Ask an admin for an invite link.":
    "انضممت إلى الفريق حديثًا؟ اطلب رابط دعوة من أحد المشرفين.",

  // A forgotten password (auth/ForgotPasswordScreen, auth/ResetPasswordScreen).
  "Forgot your password?": "هل نسيت كلمة المرور؟",
  "Tell us your email and an admin will send you a link to choose a new one.":
    "اكتب بريدك الإلكتروني، وسيرسل إليك أحد المشرفين رابطًا لاختيار كلمة مرور جديدة.",
  "Enter the email you sign in with": "اكتب البريد الإلكتروني الذي تسجّل الدخول به",
  "Ask for a link": "طلب رابط",
  "Back to sign in": "العودة إلى تسجيل الدخول",
  "Your request is with the admins": "وصل طلبك إلى المشرفين",
  "If that email has an account, an admin will send you a link, usually on WhatsApp. It works once, for {count} minutes.":
    {
      few: "إن كان لهذا البريد حساب، فسيرسل إليك أحد المشرفين رابطًا، عادةً على واتساب. يعمل الرابط مرة واحدة، لمدة {count} دقائق.",
      other:
        "إن كان لهذا البريد حساب، فسيرسل إليك أحد المشرفين رابطًا، عادةً على واتساب. يعمل الرابط مرة واحدة، لمدة {count} دقيقة.",
    },
  "In a hurry? Message an admin yourself and tell them you asked for a reset link.":
    "الأمر مستعجل؟ راسل أحد المشرفين مباشرةً وأخبره أنك طلبت رابطًا لكلمة المرور.",
  "Checking your link": "التحقق من الرابط",
  "Checking the reset link…": "جارٍ التحقق من الرابط…",
  "The link couldn't be checked": "تعذّر التحقق من الرابط",
  "This link doesn't work": "هذا الرابط لا يعمل",
  "Reset links work once, for {count} minutes. Open the link again from the message, or ask for a new one.":
    {
      few: "يعمل رابط إعادة التعيين مرة واحدة، لمدة {count} دقائق. افتحه من جديد من الرسالة، أو اطلب رابطًا آخر.",
      other:
        "يعمل رابط إعادة التعيين مرة واحدة، لمدة {count} دقيقة. افتحه من جديد من الرسالة، أو اطلب رابطًا آخر.",
    },
  "Ask for a new link": "طلب رابط جديد",
  "You'll be signed out on every device, then sign in with this one.":
    "سيُسجَّل خروجك من كل الأجهزة، ثم تسجّل الدخول بكلمة المرور الجديدة.",
  "New password": "كلمة المرور الجديدة",
  "Confirm new password": "تأكيد كلمة المرور الجديدة",
  "At least {count} characters.": {
    few: "{count} أحرف على الأقل.",
    many: "{count} حرفًا على الأقل.",
    other: "{count} حرف على الأقل.",
  },
  "At least {count} characters. A few words together are easy to remember.": {
    few: "{count} أحرف على الأقل. بضع كلمات معًا يسهل تذكّرها.",
    many: "{count} حرفًا على الأقل. بضع كلمات معًا يسهل تذكّرها.",
    other: "{count} حرف على الأقل. بضع كلمات معًا يسهل تذكّرها.",
  },
  "The passwords don't match": "كلمتا المرور غير متطابقتين",
  "Save new password": "حفظ كلمة المرور الجديدة",
  "Your password is changed": "تم تغيير كلمة المرور",
  "You're signed out everywhere. Sign in with your new password to carry on.":
    "سُجِّل خروجك من كل الأجهزة. سجّل الدخول بكلمة المرور الجديدة للمتابعة.",

  // Changing it from the account menu (auth/ChangePasswordDialog).
  "Change password": "تغيير كلمة المرور",
  "Setting a new password needs the current one.": "لاختيار كلمة مرور جديدة، اكتب الحالية أولًا.",
  "Current password": "كلمة المرور الحالية",
  "Forgot it? <link>Ask an admin for a reset link</link>":
    "هل نسيتها؟ <link>اطلب رابطًا من أحد المشرفين</link>",
  "Password changed": "تم تغيير كلمة المرور",

  // Deleting one's own account from the account menu (auth/DeleteAccountDialog), and the sign-in
  // page after it (auth/LoginScreen).
  "Delete your account?": "حذف حسابك؟",
  "This can't be undone.": "لا يمكن التراجع عن ذلك.",
  "Your name, email, WhatsApp number and password are erased, and you're signed out on every device.":
    "يُمحى اسمك وبريدك الإلكتروني ورقمك على واتساب وكلمة المرور، ويُسجَّل خروجك من كل الأجهزة.",
  "The work you did, like tasks, posts, comments and uploads, stays with the team under the name “Deleted user”.":
    "يبقى ما أنجزته من مهام ومنشورات وتعليقات وملفات مرفوعة مع الفريق، باسم «Deleted user».",
  "To confirm it's you.": "للتأكد من أنك صاحب الحساب.",
  "Enter your password": "اكتب كلمة المرور",
  "Your account has been deleted.": "تم حذف حسابك.",

  // Joining from an invite (auth/InviteAcceptScreen).
  "Checking your invitation": "التحقق من الدعوة",
  "Checking the invite link…": "جارٍ التحقق من رابط الدعوة…",
  "This invite has closed.": "انتهت هذه الدعوة.",
  "Invite links work once and expire after seven days. Ask an admin for a fresh one.":
    "يعمل رابط الدعوة مرة واحدة وتنتهي صلاحيته بعد سبعة أيام. اطلب رابطًا جديدًا من أحد المشرفين.",
  "Go to sign in": "الانتقال إلى تسجيل الدخول",
  "Can't check this invite right now.": "تعذّر التحقق من هذه الدعوة الآن.",
  "You're invited as {role}": "تمت دعوتك بصفة {role}",
  "Signing in as": "تسجيل الدخول بالبريد",
  "Link expires {date}": "تنتهي صلاحية الرابط في {date}",
  "Your name": "اسمك",
  "Tell the team what to call you": "اكتب الاسم الذي يناديك به الفريق",
  "Confirm password": "تأكيد كلمة المرور",

  // The Admin page (admin/TeamScreen).
  "Admins only.": "للمشرفين فقط.",
  "Roles, deactivation and invites are managed by an admin. Ask one if you need a teammate added.":
    "الأدوار وتعطيل الحسابات والدعوات من صلاحية المشرفين. اطلب من أحدهم إضافة زميل جديد.",
  "Back to the Overview": "العودة إلى النظرة العامة",
  "The team: Admins manage it, Managers set up clients and approve plans, Editors brief campaigns and edit posts. ENMO doesn't send email: copy each invite link and share it yourself.":
    "الفريق: المشرفون يديرونه، والمديرون يجهّزون العملاء ويوافقون على الخطط، والمحرّرون يكتبون البريفات ويعدّلون المنشورات. لا يرسل ENMO رسائل بريد: انسخ رابط كل دعوة وأرسله بنفسك.",
  "Invite teammate": "دعوة زميل",

  // Members (admin/UsersTable).
  Members: "الأعضاء",
  "Deactivating someone ends their sessions at once. The last active admin can't be demoted or deactivated. Someone who forgot their password gets a one-time link from Reset password.":
    "تعطيل حساب أي شخص ينهي جلساته فورًا. لا يمكن تعطيل آخر مشرف نشط أو تغيير دوره. من نسي كلمة المرور يحصل على رابط يعمل مرة واحدة من «إعادة تعيين كلمة المرور».",
  "Team members": "أعضاء الفريق",
  Member: "العضو",
  Role: "الدور",
  WhatsApp: "واتساب",
  "Last sign-in": "آخر دخول",
  Actions: "الإجراءات",
  "{name} is now {role}": "دور {name} الآن: {role}",
  "Role not changed": "لم يتغيّر الدور",
  "{name} can sign in again": "عاد حساب {name} إلى العمل",
  "{name} deactivated": "تم تعطيل حساب {name}",
  "Couldn't reactivate": "تعذّرت إعادة تفعيل الحساب",
  "Role for {user}": "دور {user}",
  "You can't change your own role": "لا يمكنك تغيير دورك",
  "WhatsApp number for {user}": "رقم واتساب {user}",
  "Add a number": "إضافة رقم",
  Deactivated: "معطَّل",
  "Reset password": "إعادة تعيين كلمة المرور",
  "Reset password for {user}": "إعادة تعيين كلمة مرور {user}",
  Deactivate: "تعطيل الحساب",
  "Deactivate {user}": "تعطيل حساب {user}",
  "Deactivate {user}?": "تعطيل حساب {user}؟",
  "They are signed out everywhere immediately and can't sign in until reactivated. Their work stays.":
    "ينتهي الدخول من كل الأجهزة فورًا، ولا يمكن تسجيل الدخول حتى إعادة تفعيل الحساب. ويبقى كل العمل محفوظًا.",
  Reactivate: "إعادة التفعيل",
  "Reactivate {user}": "إعادة تفعيل حساب {user}",
  "Forgot their password · {time}": "نسيان كلمة المرور · {time}",
  "Reset link works until {time}": "الرابط يعمل حتى {time}",
  "Cancel link": "إلغاء الرابط",
  "Cancel the reset link for {user}": "إلغاء رابط إعادة التعيين المرسل إلى {user}",
  "Dismiss the request of {user}": "تجاهل طلب {user}",
  "Link cancelled": "تم إلغاء الرابط",
  "Request dismissed": "تم تجاهل الطلب",
  "That didn't work": "تعذّر التنفيذ",

  // A reset link made by an admin (admin/PasswordResetDialog).
  "Reset {user}'s password": "إعادة تعيين كلمة مرور {user}",
  "They choose the new password themselves, from a link that works once, for {count} minutes.": {
    few: "يختار صاحب الحساب كلمة المرور الجديدة بنفسه، من رابط يعمل مرة واحدة لمدة {count} دقائق.",
    other:
      "يختار صاحب الحساب كلمة المرور الجديدة بنفسه، من رابط يعمل مرة واحدة لمدة {count} دقيقة.",
  },
  "Their current password keeps working until they use the link. When they do, they are signed out on every device. Make sure it's really them asking.":
    "تبقى كلمة المرور الحالية صالحة حتى استخدام الرابط، وعندها ينتهي الدخول من كل الأجهزة. تأكد أن الطلب من صاحب الحساب فعلًا.",
  "Your own password": "كلمة مرورك أنت",
  "Enter your own password": "اكتب كلمة مرورك أنت",
  "To confirm it's you making this link.": "للتأكد من أنك أنت من ينشئ هذا الرابط.",
  "Make link": "إنشاء الرابط",
  "Reset link": "رابط إعادة التعيين",
  "This is the only time the link is shown. Send it to them alone: whoever opens it first can set the password.":
    "لن يظهر الرابط مرة أخرى. أرسله إلى صاحب الحساب وحده: أول من يفتحه يمكنه اختيار كلمة المرور.",
  "Send to {user} on WhatsApp": "إرسال إلى {user} على واتساب",
  "Goes to {phone}. Check that it's their number before you send it.":
    "سيُرسل إلى {phone}. تأكد من أن الرقم صحيح قبل الإرسال.",
  "No number is saved for them, so WhatsApp asks which chat to send it to.":
    "لا يوجد رقم محفوظ، لذلك سيسألك واتساب عن المحادثة.",

  // Invites (admin/InvitesTable, admin/InviteDialog).
  Invites: "الدعوات",
  "Links work once and expire after seven days. The link itself is only shown when it's created.":
    "يعمل كل رابط مرة واحدة وتنتهي صلاحيته بعد سبعة أيام. ولا يظهر الرابط نفسه إلا عند إنشائه.",
  "No invites yet.": "لا دعوات بعد.",
  "Invited by": "الدعوة من",
  Expires: "تنتهي في",
  Joined: "الانضمام",
  "joined {date}": "تم الانضمام في {date}",
  Pending: "بانتظار القبول",
  "Accepted##invite": "مقبولة",
  "Revoked##invite": "ملغاة",
  "Expired##invite": "منتهية الصلاحية",
  "Revoke invite": "إلغاء الدعوة",
  "Revoke invite for {email}": "إلغاء دعوة {email}",
  "Revoke this invite?": "إلغاء هذه الدعوة؟",
  "The link for {email} stops working immediately.": "سيتوقف رابط {email} عن العمل فورًا.",
  "Invite for {email} revoked": "تم إلغاء دعوة {email}",
  "Invite a teammate": "دعوة زميل",

  // Which client projects an Editor sees (admin/ClientAccessFields, ClientAccessDialog).
  "Client projects for {user}": "مشاريع العملاء المتاحة للزميل {user}",
  "Admins and managers see every project. This is for an Editor.":
    "يرى المشرفون والمديرون كل المشاريع. هذا الإعداد للمحرّرين.",
  "{user} sees every client project": "تم الحفظ: تظهر للزميل {user} كل مشاريع العملاء",
  "{user} sees only their own client projects":
    "تم الحفظ: لن تظهر للزميل {user} إلا المشاريع المحددة له",
  "Client projects they see": "مشاريع العملاء المتاحة",
  "All client projects": "كل مشاريع العملاء",
  "Every project, the ones there now and the ones started later.":
    "كل المشاريع، الموجودة الآن والتي تبدأ لاحقًا.",
  "Only their own": "مشاريع محددة فقط",
  "The ones you tick below, and any they start themselves.":
    "المشاريع التي تحددها أدناه، وأي مشروع يبدؤه هذا الزميل.",
  "There are no client projects yet. They will see the ones they start.":
    "لا توجد مشاريع عملاء بعد. ستظهر لهذا الزميل المشاريع التي يبدؤها.",
  "None ticked: they start with only the projects they create.":
    "لم تحدد أي مشروع: لن تظهر لهذا الزميل إلا المشاريع التي ينشئها.",
  "{count} projects ticked.": {
    one: "تم تحديد مشروع واحد.",
    two: "تم تحديد مشروعين.",
    few: "تم تحديد {count} مشاريع.",
    many: "تم تحديد {count} مشروعًا.",
    other: "تم تحديد {count} مشروع.",
  },
  "Their own projects only": "مشاريع محددة فقط",
  "Their own · {count} projects": {
    one: "مشاريع محددة · مشروع واحد",
    two: "مشاريع محددة · مشروعان",
    few: "مشاريع محددة · {count} مشاريع",
    many: "مشاريع محددة · {count} مشروعًا",
    other: "مشاريع محددة · {count} مشروع",
  },
  "All, as {role}": "كل المشاريع (الدور: {role})",
  "They get a one-time link that expires in {count} days.": {
    one: "يصل الزميل رابط يعمل مرة واحدة وتنتهي صلاحيته بعد يوم واحد.",
    two: "يصل الزميل رابط يعمل مرة واحدة وتنتهي صلاحيته بعد يومين.",
    few: "يصل الزميل رابط يعمل مرة واحدة وتنتهي صلاحيته بعد {count} أيام.",
    many: "يصل الزميل رابط يعمل مرة واحدة وتنتهي صلاحيته بعد {count} يومًا.",
    other: "يصل الزميل رابط يعمل مرة واحدة وتنتهي صلاحيته بعد {count} يوم.",
  },
  "Everything, including the team, audit log and connected accounts.":
    "كل شيء، بما في ذلك الفريق وسجل التدقيق والحسابات المربوطة.",
  "Edits clients, approves plans and spend, reschedules publishing.":
    "تعديل العملاء، والموافقة على الخطط والإنفاق، وتغيير مواعيد النشر.",
  "Briefs campaigns, edits copy and decides approvals where the chain allows.":
    "كتابة بريفات الحملات، وتعديل النصوص، والبتّ في الموافقات حيث تسمح السلسلة.",
  "Enter a valid email address": "اكتب بريدًا إلكترونيًا صحيحًا",
  "Create invite": "إنشاء دعوة",
  "Invite ready for {email} as {role}. Share the link directly; it works once and expires {date}.":
    "الدعوة جاهزة إلى {email} بصفة {role}. أرسل الرابط مباشرةً: يعمل مرة واحدة وتنتهي صلاحيته في {date}.",
  "Invite link": "رابط الدعوة",
  "This is the only time the link is shown.": "لن يظهر الرابط مرة أخرى.",
  "Invite another": "دعوة شخص آخر",

  // Approval chains nobody can finish (admin/StalledChainsNotice).
  "Checking approval chains": "جارٍ التحقق من سلاسل الموافقات",
  "Approval chains the team can't complete": "سلاسل موافقات لا يستطيع الفريق إكمالها",
  "Posts for these clients would wait at these steps with nobody able to approve them. Open the client's approval chain to add approvers or lower the count.":
    "ستبقى منشورات هؤلاء العملاء عالقة عند هذه الخطوات دون أن يستطيع أحد الموافقة عليها. افتح سلسلة موافقات العميل لإضافة أشخاص أو تقليل العدد المطلوب.",

  // WhatsApp buttons and numbers (components/whatsapp).
  "Send on WhatsApp": "إرسال على واتساب",
  "Send on WhatsApp to": "إرسال على واتساب إلى",
  "Send on WhatsApp: {what}": "إرسال على واتساب: {what}",
  "no number": "بدون رقم",
  "Someone else (choose in WhatsApp)": "شخص آخر (اختياره في واتساب)",
  "Open WhatsApp on a chat with {name}, the message typed in":
    "فتح واتساب على محادثة {name} والرسالة مكتوبة",
  "Open WhatsApp on a chat with them, the message typed in":
    "فتح واتساب على المحادثة والرسالة مكتوبة",
  "No WhatsApp number saved for {name}: WhatsApp will ask which chat":
    "رقم واتساب {name} غير محفوظ: سيسألك واتساب عن المحادثة",
  "No WhatsApp number saved: WhatsApp will ask which chat":
    "لا يوجد رقم واتساب محفوظ: سيسألك واتساب عن المحادثة",
  "Saved your WhatsApp number": "تم حفظ رقمك على واتساب",
  "Removed your number": "تمت إزالة رقمك",
  "Saved {name}'s WhatsApp number": "تم حفظ رقم واتساب {name}",
  "Removed {name}'s number": "تمت إزالة رقم {name}",
  "The number wasn't saved": "لم يُحفظ الرقم",

  // What a teammate receives on WhatsApp (lib/whatsapp).
  "Hi {name}, a task for you on ENMO:": "مرحبًا {name}، لديك مهمة على ENMO:",
  "a task for you on ENMO:": "لديك مهمة على ENMO:",
  "Hi {name}, a task waiting for your approval on ENMO:":
    "مرحبًا {name}، هناك مهمة بانتظار موافقتك على ENMO:",
  "a task waiting for your approval on ENMO:": "هناك مهمة بانتظار موافقتك على ENMO:",
  "Due {date}": "الموعد النهائي: {date}",
  "Hi {name}, here is your link to choose a new ENMO password:":
    "مرحبًا {name}، هذا رابطك لاختيار كلمة مرور جديدة في ENMO:",
  "It works once, for {count} minutes. Keep it to yourself.": {
    few: "يعمل مرة واحدة، لمدة {count} دقائق. لا تشاركه مع أحد.",
    other: "يعمل مرة واحدة، لمدة {count} دقيقة. لا تشاركه مع أحد.",
  },
  "Hi {name}, about a project on ENMO:": "مرحبًا {name}، بخصوص مشروع على ENMO:",
  "about a project on ENMO:": "بخصوص مشروع على ENMO:",
  "Stage: {stage}": "المرحلة: {stage}",
  "Next step: {nextStep} ({date})": "الخطوة التالية: {nextStep} ({date})",
  "Next step: {nextStep}": "الخطوة التالية: {nextStep}",
  "Next date: {date}": "الموعد التالي: {date}",
  "Hi {name}, from ENMO: {notice}": "مرحبًا {name}، إشعار من ENMO: {notice}",
  "from ENMO: {notice}": "إشعار من ENMO: {notice}",

  // The Tasks screen (tasks/TasksScreen).
  "You have {count} open tasks.": {
    one: "لديك مهمة مفتوحة واحدة.",
    two: "لديك مهمتان مفتوحتان.",
    few: "لديك {count} مهام مفتوحة.",
    many: "لديك {count} مهمة مفتوحة.",
    other: "لديك {count} مهمة مفتوحة.",
  },
  "Who's doing what, by when.": "من يعمل على ماذا، وإلى متى.",
  "Drag a card to move it, or click it to see everything.":
    "اسحب البطاقة لنقلها، أو اضغط عليها لعرض كل التفاصيل.",
  "+ New task": "+ مهمة جديدة",
  "Whose tasks": "أصحاب المهام",
  Everyone: "الجميع",
  "My tasks": "مهامي",
  "Assigned by me": "أسندتُها",
  "Search tasks": "البحث في المهام",
  "Search tasks or #number": "ابحث عن مهمة أو #رقم",
  Filter: "تصفية",
  Person: "الشخص",
  Anyone: "أي شخص",
  Unassigned: "غير مُسندة",
  "#{number} didn't move": "لم تُنقل المهمة #{number}",
  "#{number} done": "أُنجزت المهمة #{number}",
  "#{number} is back": "عادت المهمة #{number}",
  "It couldn't come back": "تعذّرت الإعادة",
  "Deleted #{number} “{deleted}”.": "حُذفت المهمة #{number} «{deleted}».",
  "No tasks yet": "لا مهام بعد",
  "Add what needs doing and give it to a teammate. Everyone sees the same board.":
    "أضف المطلوب إنجازه وأسنده إلى زميل. يرى الجميع اللوحة نفسها.",
  "+ Add the first task": "+ إضافة أول مهمة",
  "No tasks match these filters.": "لا مهام تطابق عوامل التصفية.",
  "Show every task": "عرض كل المهام",
  "Showing the last {days} days. Show {count} older":
    "المعروض آخر {days} يومًا. عرض الأقدم ({count})",

  // The board (tasks/TaskBoard, tasks/TaskCard).
  "To do": "للإنجاز",
  Approval: "الموافقة",
  Column: "العمود",
  "{label}, {count} tasks": {
    zero: "{label}، لا مهام",
    one: "{label}، مهمة واحدة",
    two: "{label}، مهمتان",
    few: "{label}، {count} مهام",
    many: "{label}، {count} مهمة",
    other: "{label}، {count} مهمة",
  },
  "Add a task to {label}": "إضافة مهمة إلى «{label}»",
  "+ Add to {label}": "+ إضافة إلى «{label}»",
  "New task in {label}": "مهمة جديدة في «{label}»",
  "No tasks. Add one": "لا مهام هنا. إضافة مهمة",
  "Drop here": "أفلت البطاقة هنا",
  "Enter to add · Esc to close": "Enter للإضافة · Esc للإغلاق",
  "Drag with a pointer to move this task. With a keyboard, open the task and change its status.":
    "اسحب المهمة بالمؤشر لنقلها. من لوحة المفاتيح، افتح المهمة وغيّر حالتها.",
  "the task": "المهمة",
  "outside the board": "خارج اللوحة",
  "{column}, above “{title}”": "{column}، فوق «{title}»",
  "Picked up “{title}”.": "جارٍ نقل «{title}».",
  "Over {place}.": "الموضع الآن: {place}.",
  "Moved “{title}” to {place}.": "نُقلت «{title}» إلى {place}.",
  "Not moved.": "لم تُنقل المهمة.",
  Reopen: "إعادة فتح المهمة",
  "Reopen #{number}": "إعادة فتح المهمة #{number}",
  "Mark done": "إنهاء المهمة",
  "Mark #{number} done": "إنهاء المهمة #{number}",
  Comments: "التعليقات",
  "{count} comments": {
    one: "تعليق واحد",
    two: "تعليقان",
    few: "{count} تعليقات",
    many: "{count} تعليقًا",
    other: "{count} تعليق",
  },
  "Overdue · {day}": "متأخرة · {day}",
  Tomorrow: "غدًا",

  // A task's window (tasks/TaskDialog).
  "New task": "مهمة جديدة",
  "Give it a title. Everything else can wait.": "اكتب عنوانًا، والباقي يمكن إضافته لاحقًا.",
  "e.g. Send Barada the November report": "مثال: إرسال تقرير نوفمبر إلى بردى",
  "{name} (me)": "{name} (أنا)",
  "Changes at once": "تتغيّر فورًا",
  Priority: "الأولوية",
  "No priority": "بدون أولوية",
  "Due date": "الموعد النهائي",
  "In a week": "بعد أسبوع",
  "No client": "بدون عميل",
  "Optional: which client this is for": "اختياري: العميل الذي تخصّه المهمة",
  "Links, steps, anything the person doing it should know":
    "روابط أو خطوات أو أي شيء يفيد من سينفّذها",
  "Added by {createdBy} · {time}": "الإضافة من {createdBy} · {time}",
  "a former teammate": "زميل سابق",
  "A former teammate": "زميل سابق",
  Delete: "حذف",
  "Saving…": "جارٍ الحفظ…",
  "Save changes": "حفظ التغييرات",
  "Add task": "إضافة المهمة",
  "Adding…": "جارٍ الإضافة…",
  "Assigned to": "مُسندة إلى",
  "Nobody yet": "لا أحد بعد",
  "Take {person} off this task": "إلغاء إسناد المهمة إلى {person}",
  "Add a person": "إضافة شخص",
  "Choose a person": "اختيار شخص",
  "+ Add another person": "+ إضافة شخص آخر",
  "{count} people is the most one task can have": {
    one: "تُسند المهمة إلى شخص واحد فقط",
    two: "الحد الأقصى للمهمة الواحدة شخصان",
    few: "الحد الأقصى للمهمة الواحدة {count} أشخاص",
    many: "الحد الأقصى للمهمة الواحدة {count} شخصًا",
    other: "الحد الأقصى للمهمة الواحدة {count} شخص",
  },
  "Give it to one person or several, for example someone to do it and someone to approve it":
    "أسندها إلى شخص أو أكثر، مثلًا شخص ينفّذها وآخر يوافق عليها",
  "Added #{number}. Let {names} know on WhatsApp:":
    "أُضيفت المهمة #{number}. إبلاغ {names} على واتساب:",
  "Delete #{number}?": "حذف المهمة #{number}؟",
  "“{task}” comes off the board. You can bring it back from the message that follows.":
    "ستُزال «{task}» من اللوحة. يمكنك إعادتها من الرسالة التي ستظهر بعد الحذف.",
  "Delete task": "حذف المهمة",
  "Comments and history": "التعليقات والسجل",
  "Write a comment…": "اكتب تعليقًا…",
  "Sending…": "جارٍ الإرسال…",

  // A task's history: "ليان: نقل المهمة إلى «تم»" (tasks-model activitySentence).
  "{person} {did}": "{person}: {did}",
  commented: "تعليق",
  "added this task": "إضافة المهمة",
  "moved this to {to}": "نقل المهمة إلى «{to}»",
  "gave this to {to}": "إسناد المهمة إلى {to}",
  "took {from} off this": "إلغاء إسناد المهمة إلى {from}",
  "took the assignee off this": "إلغاء إسناد المهمة",
  "set the due date to {to}": "تحديد الموعد النهائي: {to}",
  "removed the due date": "إزالة الموعد النهائي",
  "set the priority to {to}": "تغيير الأولوية إلى «{to}»",
  "removed the priority": "إزالة الأولوية",
  "renamed this from “{from}”": "تغيير العنوان، وكان «{from}»",
  "linked this to {to}": "ربط المهمة بالعميل {to}",
  "unlinked {from}": "إلغاء ربط المهمة بالعميل {from}",
  "unlinked the client": "إلغاء ربط المهمة بالعميل",

  // A teammate gave the viewer a task (tasks/AssignmentNotice).
  "{createdBy} gave you #{number}": "مهمة جديدة لك من {createdBy}: #{number}",
  "A teammate": "أحد الزملاء",
  "See my tasks": "عرض مهامي",
  "You have {count} new tasks": {
    one: "لديك مهمة جديدة",
    two: "لديك مهمتان جديدتان",
    few: "لديك {count} مهام جديدة",
    many: "لديك {count} مهمة جديدة",
    other: "لديك {count} مهمة جديدة",
  },

  // The Projects screen (projects/ProjectsScreen, projects-model).
  "What we're doing for each client, from the first offer to support, or month by month.":
    "ما نعمل عليه لكل عميل، من العرض الأول حتى الدعم، أو شهرًا بشهر.",
  "+ New project": "+ مشروع جديد",
  "Views##tabs": "طرق العرض",
  "System projects": "مشاريع الأنظمة",
  "Monthly services": "الخدمات الشهرية",
  "All projects": "كل المشاريع",
  "My projects": "مشاريعي",
  "Search projects": "البحث في المشاريع",
  "Search a project or client": "ابحث عن مشروع أو عميل",
  "P-{number} is back": "عاد المشروع P-{number}",
  "Deleted P-{number} “{deleted}”.": "حُذف المشروع P-{number} «{deleted}».",
  "No projects yet": "لا مشاريع بعد",
  "Add the first one: a system you're building for a client, or a monthly service.":
    "أضف أول مشروع: نظام تبنيه لعميل، أو خدمة شهرية.",
  "+ Add the first project": "+ إضافة أول مشروع",
  "No projects match.": "لا مشاريع مطابقة.",
  "<b>{count}</b> active": "الجارية: <b>{count}</b>",
  "<b>{count}</b> next steps in the next two weeks": "خطوات خلال أسبوعين: <b>{count}</b>",
  "<b>{count}</b> late": "المتأخرة: <b>{count}</b>",
  "{day} · Late": "{day} · متأخر",
  "No date": "بدون تاريخ",
  "{open} of {total} tasks open": "المهام المفتوحة: {open} من {total}",
  Date: "التاريخ",
  Delivery: "التسليم",
  "No contact on record": "لا توجد جهة اتصال مسجّلة",
  "New project": "مشروع جديد",
  "A name and who it's for. The rest can wait.":
    "اكتب اسم المشروع ولمن هو، والباقي يمكن إضافته لاحقًا.",
  "e.g. Ordering system for Barada": "مثال: نظام طلبات لشركة بردى",
  "Who it's for": "اسم الشركة أو الشخص",
  "Link it to the ENMO client once they're added": "اربطه بالعميل بعد إضافته إلى ENMO",
  "Add project": "إضافة المشروع",

  // A project's window (projects/ProjectPanel).
  Project: "المشروع",
  "Project name": "اسم المشروع",
  Stage: "المرحلة",
  Stages: "المراحل",
  "Move to “{stage}”": "نقل إلى «{stage}»",
  "Moves on when: {gate}": "شرط الانتقال: {gate}",
  "Where it stands": "أين وصل المشروع",
  "Health##project": "الوضع العام",
  Owner: "المسؤول",
  "No owner": "بدون مسؤول",
  "Next step": "الخطوة التالية",
  "Next step date": "تاريخ الخطوة التالية",
  "Delivery date": "تاريخ التسليم",
  "Send to {owner} on WhatsApp": "إرسال إلى {owner} على واتساب",
  "Project and client": "المشروع والعميل",
  "ENMO client": "العميل في ENMO",
  "Not in ENMO yet (a prospect)": "ليس في ENMO بعد (عميل محتمل)",
  "Prospect's name": "اسم العميل المحتمل",
  "Changing it starts the project at that kind's first stage":
    "تغييره يعيد المشروع إلى أول مرحلة من النوع الجديد",
  "Start date": "تاريخ البدء",
  "Contact person": "جهة الاتصال",
  "E-mail": "البريد الإلكتروني",
  Description: "الوصف",
  "Not saved: {reason}": "لم يُحفظ: {reason}",
  "Delete project": "حذف المشروع",
  "Delete P-{number}?": "حذف المشروع P-{number}؟",
  "“{project}” comes off the boards. Its tasks stay on the team's board. You can bring it back from the message that follows.":
    "سيُزال «{project}» من اللوحات، وتبقى مهامه على لوحة الفريق. يمكنك إعادته من الرسالة التي ستظهر بعد الحذف.",
  "No tasks yet. They also show on the Tasks board.": "لا مهام بعد. تظهر أيضًا على لوحة المهام.",
  "Reopen: {task}": "إعادة فتح: {task}",
  "Mark done: {task}": "إنهاء: {task}",
  "Open it on the Tasks board": "فتح المهمة على لوحة المهام",
  "New task for this project": "مهمة جديدة لهذا المشروع",
  "Add a task (it goes to the owner)": "أضف مهمة (تُسند إلى المسؤول)",
  "Notes and history": "الملاحظات والسجل",
  "Add a note": "إضافة ملاحظة",
  "A meeting's outcome, an agreement with the client, anything to remember":
    "نتيجة اجتماع، أو اتفاق مع العميل، أو أي شيء يجب تذكّره",
  "Add note": "إضافة الملاحظة",

  // A project's history, as a task's (projects-model noteSentence).
  "wrote a note": "ملاحظة",
  "added this project": "إضافة المشروع",
  "moved this from “{from}” to “{to}”": "نقل المشروع من «{from}» إلى «{to}»",
  "set the status to {to}": "تغيير الحالة إلى «{to}»",
  "set the health to {to}": "تغيير الوضع العام إلى «{to}»",
  "made {to} the owner": "إسناد المشروع إلى {to}",
  "took {from} off this##project": "إلغاء إسناد المشروع إلى {from}",
  "took the owner off this": "إلغاء إسناد المشروع",
  "set the client to {to}": "تغيير العميل إلى {to}",
  "removed the client": "إزالة العميل",
  "made this a system project": "تغيير النوع إلى مشروع نظام",
  "made this a monthly service": "تغيير النوع إلى خدمة شهرية",
  "changed the kind of project": "تغيير نوع المشروع",

  // A contract's states and lines (contracts/contract-model).
  "This is a starting template, not legal advice. Have a lawyer check the text before you send it.":
    "هذا نموذج للبداية وليس استشارة قانونية. اعرض النص على محامٍ قبل إرساله.",
  "Only the team can see a draft. Edit it as much as you like, then send it.":
    "لا يرى المسودة أحد خارج الفريق. عدّلها كما تشاء، ثم أرسلها.",
  "Waiting for the client. The text is frozen. To change it, withdraw it, edit and send it again.":
    "بانتظار العميل، والنص مجمَّد. لتعديله، اسحب الاتفاقية وعدّلها ثم أرسلها من جديد.",
  "Accepted##agreement": "تم القبول",
  "Accepted by the client. This record can't be changed or removed.":
    "تم قبولها من العميل. لا يمكن تعديل هذا السجل أو حذفه.",
  Declined: "تم الرفض",
  "The client declined. Withdraw it to change the text and send it again, or void it.":
    "رفضها العميل. اسحبها لتعديل النص وإرسالها من جديد، أو أبطلها.",
  "Void##state": "أُبطلت",
  "Ended. It can't be sent or accepted.": "انتهت، ولا يمكن إرسالها أو قبولها.",
  "No fee named": "بدون أتعاب محددة",
  "{from} to {until}": "من {from} إلى {until}",
  "From {date}": "من {date}",
  "Until {date}": "حتى {date}",
  "No term set": "بدون مدة محددة",
  "Use a three-letter currency code, like USD": "استخدم رمز عملة من ثلاثة أحرف، مثل USD",
  "Type an amount like 2500 or 2,500.50, in the currency's own units":
    "اكتب مبلغًا مثل 2500 أو 2,500.50 بوحدة العملة نفسها",
  "The end date can't be before the start date": "تاريخ الانتهاء لا يمكن أن يسبق تاريخ البدء",
  "Keep the title under {count} characters": {
    few: "الحد الأقصى للعنوان {count} أحرف",
    many: "الحد الأقصى للعنوان {count} حرفًا",
    other: "الحد الأقصى للعنوان {count} حرف",
  },
  "A contract needs a title": "اكتب عنوانًا للعقد",
  "The text can't be empty": "لا يمكن ترك النص فارغًا",
  "The text is too long": "النص أطول من المسموح",
  "Type your full name to accept": "اكتب اسمك الكامل للقبول",
  "Keep your name under {count} characters": {
    few: "الحد الأقصى للاسم {count} أحرف",
    many: "الحد الأقصى للاسم {count} حرفًا",
    other: "الحد الأقصى للاسم {count} حرف",
  },

  // A client's or campaign's contracts (contracts/ContractAction, contracts/ContractsPanel).
  Contract: "العقد",
  "Draft an agreement for {client} from this campaign's approved plan, send it by private link, and keep the accepted copy.":
    "أعدّ اتفاقية مع {client} من خطة هذه الحملة بعد الموافقة عليها، وأرسلها برابط خاص، واحتفظ بالنسخة المقبولة.",
  "No contract has been drafted for this campaign yet.": "لم يُعدّ أي عقد لهذه الحملة بعد.",
  "No contract has been drafted for {client} yet.": "لم يُعدّ أي عقد مع {client} بعد.",
  "Draft a contract": "إعداد عقد",
  "Draft contract": "إعداد العقد",
  "A manager or admin drafts and sends contracts.":
    "إعداد العقود وإرسالها من صلاحية المدير أو المشرف.",
  "No campaign: a general agreement": "بدون حملة: اتفاقية عامة",
  "Drafted {number}": "تم إعداد {number}",
  "Couldn't draft the contract": "تعذّر إعداد العقد",
  "The text is filled from {client}, the campaign's brief and its approved plan. You edit it before sending.":
    "يُملأ النص من بيانات {client} وبريف الحملة وخطتها الموافَق عليها. يمكنك تعديله قبل الإرسال.",
  "The text is filled from {client}, and a campaign's approved plan if you pick one. You edit it before sending.":
    "يُملأ النص من بيانات {client}، ومن خطة حملة موافَق عليها إن اخترت واحدة. يمكنك تعديله قبل الإرسال.",
  "Leave empty to name it after the campaign.": "اتركه فارغًا ليأخذ اسم الحملة.",
  "Empty: the campaign's start.": "إن بقي فارغًا: بداية الحملة.",
  "Empty: the campaign's end.": "إن بقي فارغًا: نهاية الحملة.",

  // One contract, open (contracts/ContractEditor).
  "Send this agreement?": "إرسال هذه الاتفاقية؟",
  "Sending freezes the text. To change it afterwards you withdraw it, edit it and send it again as a new version. After sending, make a link for the client.":
    "يتجمّد النص بعد الإرسال. لتعديله لاحقًا، اسحب الاتفاقية وعدّلها ثم أرسلها كنسخة جديدة. وبعد الإرسال، أنشئ رابطًا للعميل.",
  "Withdraw this agreement?": "سحب هذه الاتفاقية؟",
  Withdraw: "سحب",
  "It goes back to a draft and every link to it stops working. If you send it again it is a new version and needs a new link.":
    "تعود مسودةً وتتوقف كل روابطها عن العمل. إذا أرسلتها من جديد فهي نسخة جديدة وتحتاج إلى رابط جديد.",
  "Void this agreement?": "إبطال هذه الاتفاقية؟",
  Void: "إبطال",
  "Voiding ends the agreement for good and its links stop working. The record stays in the list.":
    "الإبطال ينهي الاتفاقية نهائيًا ويوقف روابطها. ويبقى سجلّها في القائمة.",
  "Write the text again?": "كتابة النص من جديد؟",
  "Write again": "كتابة من جديد",
  "The text is written again from the template with the fee, the term and the campaign's plan as they are now. Anything you typed into the text is lost.":
    "يُكتب النص من جديد من النموذج، بالأتعاب والمدة وخطة الحملة كما هي الآن. ويضيع كل ما كتبته في النص.",
  "Agreement sent. Make a link for the client below.":
    "تم إرسال الاتفاقية. أنشئ رابطًا للعميل من الأسفل.",
  "Back to a draft": "عادت الاتفاقية مسودةً",
  "Agreement voided": "تم إبطال الاتفاقية",
  "Text written again": "كُتب النص من جديد",
  "Couldn't save the agreement": "تعذّر حفظ الاتفاقية",
  Fee: "الأتعاب",
  "No fee": "بدون أتعاب",
  Starts: "تبدأ في",
  Ends: "تنتهي في",
  "The fee and the dates are kept with the contract. To put a changed fee or term into the text, write the text again from the template.":
    "تُحفظ الأتعاب والتواريخ مع العقد. لتظهر الأتعاب أو المدة المعدَّلة في النص، اكتب النص من جديد من النموذج.",
  "Write it as plain text. A line starting with # is a heading, one starting with - is a list item, and **words between stars** are bold. Parts marked {{like this}} need writing before it can be sent.":
    "اكتبه نصًا عاديًا. السطر الذي يبدأ بالرمز # عنوان، والذي يبدأ بالرمز - بند في قائمة، و**الكلمات بين النجوم** بخط عريض. الأجزاء المكتوبة {{هكذا}} يجب إكمالها قبل الإرسال.",
  "Edit the text": "تعديل النص",
  "Preview as the client sees it": "معاينة كما يراها العميل",
  "Write the text again": "كتابة النص من جديد",
  "Accepted by": "القبول من",
  "Accepted on": "تاريخ القبول",
  "From internet address": "من عنوان الإنترنت (IP)",
  "Fingerprint of the accepted text (SHA-256)": "بصمة النص المقبول (SHA-256)",
  "Declined on {dateTime}": "تاريخ الرفض: {dateTime}",
  "Sent {dateTime}.": "تاريخ الإرسال: {dateTime}.",
  "Send to client": "إرسال إلى العميل",
  "Withdraw to edit": "سحب للتعديل",
  "A manager or admin drafts, sends and voids contracts.":
    "إعداد العقود وإرسالها وإبطالها من صلاحية المدير أو المشرف.",
  "Write the parts still marked {unfilled}, then save, before sending. The fee and dates above only reach the text when it is written again from the template.":
    "أكمل الأجزاء التي ما زالت فارغة ({unfilled}) ثم احفظ قبل الإرسال. الأتعاب والتواريخ أعلاه لا تصل إلى النص إلا عند كتابته من جديد من النموذج.",
  "Save your changes before sending.": "احفظ تغييراتك قبل الإرسال.",
  "{clientName} has accepted. A link shows them the accepted copy again, to read or print. They need no account.":
    "تم القبول من {clientName}. يعرض الرابط النسخة المقبولة من جديد للقراءة أو الطباعة، دون الحاجة إلى حساب.",
  "The page shows only this agreement. {clientName} reads it and accepts by typing their full name, or declines with a reason. They need no account.":
    "لا تعرض الصفحة سوى هذه الاتفاقية. يقرؤها من يمثّل {clientName} ويقبلها بكتابة اسمه الكامل، أو يرفضها مع ذكر السبب، دون الحاجة إلى حساب.",
  "On the page they also read: {TYPED_NAME_NOTICE}":
    "وتعرض الصفحة هذا التوضيح أيضًا: {TYPED_NAME_NOTICE}",
  "Send the agreement first. A draft shows the client nothing, even through a link.":
    "أرسل الاتفاقية أولًا. المسودة لا تعرض للعميل شيئًا، حتى من خلال رابط.",
  "This agreement can no longer be opened by the client.":
    "لم يعد بإمكان العميل فتح هذه الاتفاقية.",

  // The agreement as the client reads it (contracts/PublicContractScreen).
  "Agreement {number}": "الاتفاقية {number}",
  Print: "طباعة",
  "Accept this agreement": "قبول هذه الاتفاقية",
  "After reading the agreement above, type your full name to accept it on behalf of {clientName}.":
    "بعد قراءة الاتفاقية أعلاه، اكتب اسمك الكامل لقبولها نيابةً عن {clientName}.",
  "Your full name": "اسمك الكامل",
  "I agree": "أوافق",
  "Decline instead": "رفض الاتفاقية",
  "Decline this agreement": "رفض هذه الاتفاقية",
  "Why are you declining?": "ما سبب الرفض؟",
  "ENMO reads this and may send you a changed version.":
    "يقرأ فريق ENMO ما تكتبه هنا، وقد يرسل إليك نسخة معدَّلة.",
  "Send decline": "إرسال الرفض",
  "Back to the agreement": "العودة إلى الاتفاقية",
  "Accepted by {acceptedName} on {dateTime}": "تم القبول من {acceptedName} بتاريخ {dateTime}",
  "Accepted by {acceptedName}": "تم القبول من {acceptedName}",
  "ENMO has kept this agreement exactly as shown above. It can't be changed. Print this page to keep a copy.":
    "تحتفظ ENMO بهذه الاتفاقية كما تظهر أعلاه تمامًا، ولا يمكن تعديلها. اطبع هذه الصفحة للاحتفاظ بنسخة منها.",
  "Fingerprint of the text (SHA-256): {fingerprint}": "بصمة النص (SHA-256): {fingerprint}",
  "You declined this agreement on {dateTime}": "تم رفض هذه الاتفاقية من جانبك بتاريخ {dateTime}",
  "You declined this agreement": "تم رفض هذه الاتفاقية من جانبك",
  "If you have changed your mind, ask your contact at ENMO to send it again.":
    "إذا غيّرت رأيك، فاطلب من الشخص الذي تتواصل معه في ENMO إرسالها من جديد.",

  // The frame of the clients' pages (public/PublicShell).
  "Prepared by ENMO": "من إعداد ENMO",
  "This private link was made for {clientName} and works until {date}. Please don't forward it.":
    "هذا رابط خاص أُعدّ من أجل {clientName} ويعمل حتى {date}. نرجو عدم إرساله إلى آخرين.",
  "This link is no longer valid.": "لم يعد هذا الرابط صالحًا.",
  "It may have expired or been replaced. Ask your contact at ENMO for a new one.":
    "ربما انتهت صلاحيته أو حلّ محله رابط آخر. اطلب رابطًا جديدًا من الشخص الذي تتواصل معه في ENMO.",
  Loading: "جارٍ التحميل",

  // The posts a client reviews (review/ReviewScreen, review/PostReviewCard, review-model).
  "Nothing is ready for you to review yet. Please check back soon.":
    "لا توجد منشورات جاهزة لمراجعتك بعد. ستجدها هنا قريبًا.",
  "Thank you. You have answered every post.": "شكرًا لك. وصلنا ردّك على كل المنشورات.",
  "{count} posts are waiting for your answer. Read each one, then approve it or ask for changes.": {
    one: "منشور واحد بانتظار ردّك. اقرأه، ثم وافق عليه أو اطلب تعديلات.",
    two: "منشوران بانتظار ردّك. اقرأ كل منشور، ثم وافق عليه أو اطلب تعديلات.",
    few: "{count} منشورات بانتظار ردّك. اقرأ كل منشور، ثم وافق عليه أو اطلب تعديلات.",
    many: "{count} منشورًا بانتظار ردّك. اقرأ كل منشور، ثم وافق عليه أو اطلب تعديلات.",
    other: "{count} منشور بانتظار ردّك. اقرأ كل منشور، ثم وافق عليه أو اطلب تعديلات.",
  },
  "So the team knows who answered.": "ليعرف الفريق ممن وصله الردّ.",
  "Post {number}": "المنشور {number}",
  "Planned for {date}": "موعد النشر المخطَّط: {date}",
  "Waiting for your answer": "بانتظار ردّك",
  "Approved by the team": "تمت الموافقة من الفريق",
  "Planned to go out": "مجدول للنشر",
  "You approved this.": "لقد وافقت على هذا المنشور.",
  "You asked for changes.": "لقد طلبت تعديلات على هذا المنشور.",
  "You approved an earlier version. It changed since, so please look again.":
    "لقد وافقت على نسخة سابقة، وتغيّر المنشور بعدها. نرجو أن تراجعه من جديد.",
  "You asked for changes to an earlier version. It changed since, so please look again.":
    "لقد طلبت تعديلات على نسخة سابقة، وتغيّر المنشور بعدها. نرجو أن تراجعه من جديد.",
  "What would you like changed?": "ما الذي تودّ تعديله؟",
  "Say what you would like changed.": "اكتب ما تودّ تعديله.",
  "Add your name above first, so the team knows who answered.":
    "اكتب اسمك في الأعلى أولًا، ليعرف الفريق ممن وصله الردّ.",
  "Approve {label}": "الموافقة على {label}",
  "Ask for changes to {label}": "طلب تعديلات على {label}",
  "Change my answer": "تغيير ردّي",
  "Keep my answer": "الإبقاء على ردّي",
  "{label} on {names}": "{label} على {names}",
  "{label} on {names}, picture {index} of {count}":
    "{label} على {names}، الصورة {index} من {count}",
  "The pictures are not ready to show yet.": "الصور غير جاهزة للعرض بعد.",

  // What clients answered, on the team's side (review/ClientAnswers, review/ReviewLinkAction).
  "Client review": "مراجعة العميل",
  "Send {client} a private link to read this campaign's posts and approve them or ask for changes. They need no account.":
    "أرسل إلى {client} رابطًا خاصًا لقراءة منشورات هذه الحملة والموافقة عليها أو طلب تعديلات، دون الحاجة إلى حساب.",
  "{client} hasn't answered yet.": "لم يصل ردّ من {client} بعد.",
  "Client answers": "ردود العملاء",
  "No answers from the client yet.": "لم يصل ردّ من العميل بعد.",
  "The client": "العميل",
  "the client": "العميل",
  "A client asked for changes. Request changes passes their words to the team's agents as your own request, and the post is reworked. Set aside closes the answer and leaves the post as it is.":
    "طلب أحد العملاء تعديلات. «طلب تعديلات» ينقل كلامه إلى الوكلاء كأنه طلبك أنت، ويُعاد العمل على المنشور. أما «تنحية» فتغلق الردّ وتترك المنشور كما هو.",
  "Approved an earlier version": "موافقة على نسخة سابقة",
  "Asked for changes": "طلب تعديلات",
  "Asked for changes to an earlier version": "طلب تعديلات على نسخة سابقة",
  "What to change": "ما المطلوب تعديله",
  "Copy and visuals": "النص والصور",
  "Copy only": "النص فقط",
  "Visuals only": "الصور فقط",
  "Dealt with by {name} {time}": "تمت المعالجة من {name} {time}",
  "Dealt with {time}": "تمت المعالجة {time}",
  "Sent on: {postRef} will be reworked with the client's words":
    "تم الإرسال: سيُعاد العمل على {postRef} حسب كلام العميل",
  "Set aside: {postRef} is left as it is": "تمت التنحية: يبقى {postRef} كما هو",
  "Needs the client's approval before it is scheduled": "بحاجة إلى موافقة العميل قبل الجدولة",
  "{who} approved it": "تمت الموافقة من {who}",
  "{who} approved it (an earlier version)": "تمت الموافقة من {who} (على نسخة سابقة)",
  "{who} asked for changes (an earlier version)": "طلب تعديلات من {who} (على نسخة سابقة)",
  "{who} asked for changes: “{words}”": "طلب تعديلات من {who}: «{words}»",
  "{who} asked for changes (an earlier version): “{words}”":
    "طلب تعديلات من {who} (على نسخة سابقة): «{words}»",
  "{answer}. Scheduling waits for the client": "{answer}. الجدولة بانتظار العميل",

  // Links made for a client (share/ShareLinkPanel, share-model).
  "Who is it for?": "لمن هذا الرابط؟",
  "Ahmad, marketing lead": "أحمد، مدير التسويق",
  "Say who the link is for, so the team can tell the links apart later.":
    "اكتب لمن هذا الرابط، ليميّز الفريق بين الروابط لاحقًا.",
  "Works for": "مدة الصلاحية",
  "Copy it now: the address is shown this once.": "انسخه الآن: لن يظهر العنوان مرة أخرى.",
  "Copy it now: it is shown this once. Anyone with the link can open it, so send it only to the client.":
    "انسخه الآن: لن يظهر مرة أخرى. كل من لديه الرابط يمكنه فتحه، فلا ترسله إلا إلى العميل.",
  "Links made": "الروابط المُنشأة",
  "No link yet. Make one, then send it to {clientName}: they need no account.":
    "لا يوجد رابط بعد. أنشئ رابطًا ثم أرسله إلى {clientName}، دون الحاجة إلى حساب.",
  "Active · not opened yet": "يعمل · لم يُفتح بعد",
  "Active · opened {count} times": {
    one: "يعمل · فُتح مرة واحدة",
    two: "يعمل · فُتح مرتين",
    few: "يعمل · فُتح {count} مرات",
    many: "يعمل · فُتح {count} مرة",
    other: "يعمل · فُتح {count} مرة",
  },
  "{clientName}: review links": "{clientName}: روابط المراجعة",
  "{clientName}: report links": "{clientName}: روابط التقرير",
  "{clientName}: contract links": "{clientName}: روابط العقد",
  "A manager or admin makes the review link for {clientName}.":
    "لإرسال رابط مراجعة إلى {clientName}، اطلب إنشاءه من مدير أو مشرف.",
  "A manager or admin makes the report link for {clientName}.":
    "لإرسال رابط التقرير إلى {clientName}، اطلب إنشاءه من مدير أو مشرف.",
  "A manager or admin makes the contract link for {clientName}.":
    "لإرسال رابط العقد إلى {clientName}، اطلب إنشاءه من مدير أو مشرف.",
  "Make a review link": "إنشاء رابط مراجعة",
  "Make a report link": "إنشاء رابط للتقرير",
  "Make a contract link": "إنشاء رابط للعقد",
  "The review link for {clientName}": "رابط المراجعة: {clientName}",
  "The report link for {clientName}": "رابط التقرير: {clientName}",
  "The contract link for {clientName}": "رابط العقد: {clientName}",
  "Review link made for {name}": "تم إنشاء رابط المراجعة: {name}",
  "Report link made for {name}": "تم إنشاء رابط التقرير: {name}",
  "Contract link made for {name}": "تم إنشاء رابط العقد: {name}",
  "Report link for {name} revoked": "تم إلغاء رابط التقرير: {name}",
  "Contract link for {name} revoked": "تم إلغاء رابط العقد: {name}",
  "It no longer opens the review page. Make a new one if {clientName} still needs a link.":
    "لم يعد يفتح صفحة المراجعة. عند الحاجة، أنشئ رابطًا جديدًا وأرسله إلى {clientName}.",
  "It no longer opens the report. Make a new one if {clientName} still needs a link.":
    "لم يعد يفتح التقرير. عند الحاجة، أنشئ رابطًا جديدًا وأرسله إلى {clientName}.",
  "It no longer opens the contract. Make a new one if {clientName} still needs a link.":
    "لم يعد يفتح العقد. عند الحاجة، أنشئ رابطًا جديدًا وأرسله إلى {clientName}.",
  "Revoke the report link for {name}?": "إلغاء رابط التقرير: {name}؟",
  "Revoke the contract link for {name}?": "إلغاء رابط العقد: {name}؟",
  "Anyone who has it is shut out at once: it stops opening the review page. This can't be undone; make a new link if {clientName} still needs one.":
    "يتوقف الرابط فورًا عند كل من لديه، ولا يعود يفتح صفحة المراجعة. لا يمكن التراجع عن ذلك. عند الحاجة، أنشئ رابطًا جديدًا وأرسله إلى {clientName}.",
  "Anyone who has it is shut out at once: it stops opening the report. This can't be undone; make a new link if {clientName} still needs one.":
    "يتوقف الرابط فورًا عند كل من لديه، ولا يعود يفتح التقرير. لا يمكن التراجع عن ذلك. عند الحاجة، أنشئ رابطًا جديدًا وأرسله إلى {clientName}.",
  "Anyone who has it is shut out at once: it stops opening the contract. This can't be undone; make a new link if {clientName} still needs one.":
    "يتوقف الرابط فورًا عند كل من لديه، ولا يعود يفتح العقد. لا يمكن التراجع عن ذلك. عند الحاجة، أنشئ رابطًا جديدًا وأرسله إلى {clientName}.",

  // What the client receives with the link: to a company, so in the plural.
  "Hello {clientName}. Your posts are ready to review. Approve each one, or tell us what to change:\n{url}":
    "مرحبًا {clientName}، منشوراتكم جاهزة للمراجعة. يمكنكم الموافقة على كل منشور، أو إخبارنا بما تودّون تعديله:\n{url}",
  "Hello {clientName}. Your report is ready to read:\n{url}":
    "مرحبًا {clientName}، تقريركم جاهز للقراءة:\n{url}",
  "Hello {clientName}. Your agreement is ready to read and accept:\n{url}":
    "مرحبًا {clientName}، اتفاقيتكم جاهزة للقراءة والقبول:\n{url}",

  // Saving a post's words (hooks/usePosts).
  "{ref} copy saved": "تم حفظ نص {ref}",
  "Approval round {round} is open for it; the earlier round is closed.":
    "فُتحت له جولة الموافقة {round}، وأُغلقت الجولة السابقة.",
  "The edit is on the post.": "التعديل ظاهر على المنشور.",

  // Used in several parts of the app.
  "Logged to the audit trail as one approve-all by {user}.":
    "سُجّلت في سجل التدقيق كموافقة جماعية واحدة من {user}.",
  "Open the campaign thread": "فتح محادثة الحملة",
  "Waiting for your OK": "بانتظار موافقتك",
  "Waiting on {stepName}": "بانتظار {stepName}",
  Caption: "الكابشن",
  "The Copywriter is on it.": "يعمل عليه كاتب المحتوى الآن.",
  "In OpenDesign": "المسار في OpenDesign",
  Size: "الحجم",
  Length: "المدة",
  "Brought in from Design": "مُضاف من التصميم",
  "From Design": "من التصميم",
  "Download failed": "تعذّر التنزيل",
  Picture: "صورة",
  Video: "فيديو",
  File: "ملف",
  "Scene {sceneIndex}": "المشهد {sceneIndex}",
  "Slide {slideIndex}": "الشريحة {slideIndex}",
  Carousel: "كاروسيل",
  Story: "ستوري",
  "Results in": "وصلت النتائج",

  // The shared package's words on the Tasks board (TEAM_TASK_*).
  "Not started yet": "لم تبدأ بعد",
  "Someone is on it": "هناك من يعمل عليها",
  "Done, waiting for someone to approve it": "أُنجزت وتنتظر من يوافق عليها",
  Low: "منخفضة",
  High: "عالية",
  Urgent: "عاجلة",

  // The shared package's words about projects (PROJECT_*). What moves a stage on follows "شرط الانتقال:".
  "System project": "مشروع نظام",
  "Monthly service": "خدمة شهرية",
  Running: "جارٍ",
  "Waiting on the client": "بانتظار العميل",
  Paused: "متوقف مؤقتًا",
  Good: "جيد",
  "At risk": "معرّض للتعثّر",
  "Offer and contact": "العرض والتواصل",
  "The client accepts the offer": "قبول العميل للعرض",
  "Agreement and signing": "الاتفاق والتوقيع",
  "The contract is signed and the start date is set": "توقيع العقد وتحديد تاريخ البدء",
  "Analysis and requirements": "التحليل والمتطلبات",
  "The client approves the requirements": "موافقة العميل على المتطلبات",
  Development: "التطوير",
  "A trial version is ready": "جاهزية نسخة تجريبية",
  "Trial and changes": "التجربة والتعديلات",
  "The client approves the final version": "موافقة العميل على النسخة النهائية",
  "Delivery and training": "التسليم والتدريب",
  "The client signs off the delivery": "اعتماد العميل للتسليم",
  "Operation and support": "التشغيل والدعم",
  "Month plan": "خطة الشهر",
  "The client approves the plan": "موافقة العميل على الخطة",
  "Content production": "إنتاج المحتوى",
  "The content is ready for review": "جاهزية المحتوى للمراجعة",
  "The client approves": "موافقة العميل",
  "All of the month's content is published": "نشر كل محتوى الشهر",
  "Report and results": "التقرير والنتائج",
  "The report reaches the client, and next month's plan starts":
    "وصول التقرير إلى العميل وبدء خطة الشهر التالي",

  // What accepting an agreement means, on the client's page (TYPED_NAME_NOTICE).
  "Accepting means typing your full name and choosing I agree. ENMO keeps your name, the time, your internet address and the exact text you read. It is a typed-name acceptance, not a qualified electronic signature.":
    "القبول يعني كتابة اسمك الكامل واختيار «أوافق». تحتفظ ENMO باسمك ووقت القبول وعنوان الإنترنت الذي تستخدمه والنص الذي قرأته كما هو. هذا قبول بكتابة الاسم، وليس توقيعًا إلكترونيًا معتمدًا.",
};

# Privacy: the Sinko app · الخصوصية: تطبيق سينكو

[English](#english) · [العربية](#arabic)

*A draft for the maintainer to publish (for example as `docs/privacy-app.md` in Sinko, next to `docs/privacy.md`), and the page the
stores' "privacy policy" link points to. Every sentence here describes what the app's code does; change it together with the code.*

<a id="english"></a>

## Privacy statement for the Sinko app

*This statement applies to the Sinko app 1.1 for iPhone, iPad and Android.*

**In one sentence:** the app talks to your Sinko box, on your home network, or, if you switch on *Reach from away*, through Sinko's
relay, which passes along messages that only your phone and your box can read. It sends nothing about you or your family to the project
or to anyone else. It collects no data: there is no account, no analytics, no advertising and no tracking.

What the box itself does (it asks an upstream DNS service for the sites it does not block, it can count itself anonymously if you say
yes, it updates from GitHub) is described in Sinko's own [privacy statement](https://github.com/iret33/sinko/blob/master/docs/privacy.md).
This page is about the app.

### Control at home, and from away if you choose

The app is a remote control for your box, and it works only where the box is: on your home Wi‑Fi.

* **Finding the box.** The app looks for the box on your Wi‑Fi: it listens for the box announcing itself (Bonjour), asks for the name
  `sinko.local`, and asks the addresses of your Wi‑Fi one by one whether one of them is a Sinko box. You can also type the address.
* **Talking to it.** Everything you see and change in the app (your children's devices, the apps you block, bedtime, timers, the box's
  settings) is read from and written to the box, directly, over your home network, the same way the box's own page in a browser does.
* **Only to a home address.** The app's code refuses to send a request anywhere but a private home‑network address (`10.x.x.x`,
  `172.16.x.x` to `172.31.x.x`, `192.168.x.x`). A name is looked up first and judged by the address it leads to. So the parent password and
  the session never go to the internet, even if a name were made to point elsewhere.
* **Plain HTTP, at home.** The box answers in plain HTTP, like its page and like most home routers. That is why the app asks for the
  permission to use your local network.
* **From away, only if you switch it on.** In My box, *Reach from away* pairs this phone with your box while you are at home: the phone
  makes a key that never leaves its keychain, and the box gives its own. From then on, when the box does not answer on your Wi‑Fi, the app
  sends its requests through Sinko's relay (`relay.sayedho.me`), encrypted end to end between the phone and the box (the Noise protocol).
  The relay passes them along and cannot read them: not the password, not the session, not your rules, not what the box answers.
* **What the relay sees.** Your phone's internet address and your box's, a random number that tells it which box to pass a message to,
  when, and how many bytes. It keeps counts per hour only (how many messages, how many boxes connected), not addresses, numbers or
  messages. It needs no account and sets no cookies.
* **Switching it off.** *Turn off for this phone* tells the box to forget this phone and deletes the phone's key.

#### The local network permission

* **iPhone and iPad** ask once: *"Sinko would like to find and connect to devices on your local network."* The app needs it to find the
  box and to talk to it. If you say no, the app cannot reach your box; you can change your mind in Settings, Sinko, Local Network.
* **Android** gives the app access to the network it is on (the permissions *internet*, *network state*, *Wi‑Fi state* and *Wi‑Fi
  multicast*, the last one to hear the box's Bonjour announcement). It asks nothing at the start.

### The one request to the internet, and only if you switch it on

**Alerts** are off until you switch them on (My box, Alerts). One of them, *A new version of Sinko*, needs to know the latest version:
when the app cannot ask the box itself (it is not signed in), it asks GitHub (`api.github.com`) which version of Sinko is the latest, at
most every 6 hours. The request asks only that; nothing about you, your family or your box goes with it. GitHub sees the phone's internet
address, as any website does, and its own privacy policy applies.

The other alerts look at the box only while the phone is on the same Wi‑Fi as the box. All alerts are notifications made by the phone
itself: there is no push service and no server.

Links you tap (release notes, the project's pages, Pi-hole's own page on the box) open in the browser. Opening them is up to you.

### What the app keeps on the phone

Everything below stays on this phone, and is removed when you delete the app:

* the boxes you used: their address, their name and their number (from the box);
* the box's session and, only if you switch on *Keep me signed in*, the parent password: both in the phone's secure storage (the iOS
  keychain, Android's encrypted storage), on this phone only, never in a backup and never on another phone. *Sign out* forgets the
  session; switching *Keep me signed in* off forgets the password;
* your choices: the language, which alerts are on, and what the alerts last saw (so they do not repeat themselves);
* what the widgets show: the status line (for example "Internet off"), the box's name and how many lookups were stopped today. The widgets
  never show a child's or a device's name.

### Backups

*Backup* in My box asks the box for its own backup file and hands it to the phone's share menu: you choose where it goes. The file holds the
box's settings, including your children's devices and a scrambled form of the parent password, so keep it private. *Restore* sends a
backup file you pick back to your box, and nowhere else.

### The demo

*Try without a box* opens the app against a pretend box that lives in the app's memory. It makes no request at all, to your network or to
the internet, and keeps nothing once you leave it.

### Children

The app is for parents. It shows the names you gave your children's devices and what the box did for them, read from your box. It does not
collect anything about children, and it sends nothing about them anywhere.

### What the stores' privacy labels say

**Data Not Collected** (App Store) and **No data collected, no data shared** (Google Play): the app sends no data to the developer or to
any third party. The GitHub question above carries no data about you.

### Questions, and changes

Questions: [github.com/iret33/sinko/issues](https://github.com/iret33/sinko/issues). This statement changes together with the app, in the
open; if the app ever needs to send something new, this statement changes first, with the version that does it.

<a id="arabic"></a>

<div dir="rtl" lang="ar">

## بيان الخصوصية لتطبيق سينكو

*ينطبق هذا البيان على تطبيق سينكو 1.1 لأجهزة آيفون وآيباد وأندرويد.*

**باختصار:** يتواصل التطبيق مع صندوق سينكو الخاص بك على شبكة بيتك، أو، إن شغّلت *الوصول من خارج البيت*، عبر مُرحِّل سينكو الذي ينقل
رسائل لا يقرؤها إلا هاتفك وصندوقك. لا يرسل شيئًا عنك أو عن عائلتك إلى المشروع ولا إلى أي جهة أخرى. ولا يجمع أي بيانات: ليس فيه حساب،
ولا أدوات إحصاء، ولا إعلانات، ولا تتبّع.

أما ما يفعله الصندوق نفسه (يسأل خدمة DNS خارجية عن المواقع التي لا يحظرها، ويستطيع أن يحتسب نفسه في عدّاد مجهول إن وافقت، ويتحدّث من
GitHub) فيشرحه [بيان الخصوصية](https://github.com/iret33/sinko/blob/master/docs/privacy.md) الخاص بسينكو. وهذه الصفحة عن التطبيق.

### التحكم في البيت، ومن خارجه إن اخترت

التطبيق جهاز تحكم عن بُعد لصندوقك، ولا يعمل إلا حيث يكون الصندوق: على شبكة الواي فاي في بيتك.

* **البحث عن الصندوق.** يبحث التطبيق عن الصندوق على شبكتك: يستمع إلى إعلان الصندوق عن نفسه (Bonjour)، ويسأل عن الاسم `sinko.local`،
  ويسأل عناوين شبكتك واحدًا واحدًا إن كان أحدها صندوق سينكو. وتستطيع أيضًا أن تكتب العنوان بنفسك.
* **التواصل معه.** كل ما تراه في التطبيق وتغيّره (أجهزة أطفالك، والتطبيقات التي تحظرها، ووقت النوم، والمؤقتات، وإعدادات الصندوق) يُقرأ من
  الصندوق ويُكتب فيه مباشرة عبر شبكة بيتك، كما تفعل صفحة الصندوق في المتصفح.
* **إلى عنوان منزلي فقط.** يرفض كود التطبيق إرسال أي طلب إلا إلى عنوان خاص بشبكة منزلية (`10.x.x.x`، أو من `172.16.x.x` إلى
  `172.31.x.x`، أو `192.168.x.x`). ويُبحث عن الاسم أولًا ويُحكم عليه بالعنوان الذي يقود إليه. فلا تذهب كلمة مرور الوالدين ولا الجلسة إلى
  الإنترنت أبدًا، حتى لو وُجّه اسم إلى مكان آخر.
* **HTTP عادي، داخل البيت.** يجيب الصندوق بـ HTTP عادي، مثل صفحته ومثل أغلب أجهزة الراوتر المنزلية. ولهذا يطلب التطبيق إذن استخدام
  شبكتك المحلية.
* **من خارج البيت، فقط إن شغّلته.** في «صندوقي»، يربط *الوصول من خارج البيت* هذا الهاتف بصندوقك وأنت في البيت: يصنع الهاتف مفتاحًا
  لا يغادر سلسلة مفاتيحه أبدًا، ويعطي الصندوق مفتاحه. بعد ذلك، حين لا يجيب الصندوق على شبكة Wi‑Fi، يرسل التطبيق طلباته عبر مُرحِّل
  سينكو (`relay.sayedho.me`) مشفّرة من طرف إلى طرف بين الهاتف والصندوق (بروتوكول Noise). ينقلها المُرحِّل ولا يستطيع قراءتها: لا كلمة
  المرور، ولا الجلسة، ولا قواعدك، ولا ما يجيب به الصندوق.
* **ما يراه المُرحِّل.** عنوان هاتفك على الإنترنت وعنوان صندوقك، ورقمًا عشوائيًا يعرف به إلى أي صندوق ينقل الرسالة، ومتى، وكم بايتًا.
  لا يحفظ إلا أعدادًا لكل ساعة (كم رسالة، وكم صندوقًا متصلًا)، لا العناوين ولا الأرقام ولا الرسائل. لا يحتاج إلى حساب ولا يضع ملفات
  تعريف الارتباط.
* **إيقافه.** *أوقفه لهذا الهاتف* يطلب من الصندوق أن ينسى هذا الهاتف ويحذف مفتاح الهاتف.

#### إذن الشبكة المحلية

* **آيفون وآيباد** يسألانك مرة واحدة: *«يريد سينكو العثور على الأجهزة الموجودة على شبكتك المحلية والاتصال بها»*. يحتاج التطبيق إلى
  هذا الإذن ليجد الصندوق ويتواصل معه. وإن رفضت فلن يصل التطبيق إلى صندوقك، وتستطيع تغيير رأيك من الإعدادات ثم سينكو ثم «الشبكة المحلية».
* **أندرويد** يعطي التطبيق الوصول إلى الشبكة المتصل بها (أذونات *الإنترنت* و*حالة الشبكة* و*حالة الواي فاي* و*البث المتعدد للواي فاي*،
  والأخير ليسمع إعلان الصندوق عن نفسه عبر Bonjour). ولا يسألك شيئًا عند البدء.

### الطلب الوحيد إلى الإنترنت، وفقط إن شغّلته

**التنبيهات** متوقفة حتى تشغّلها (صندوقي ثم التنبيهات). وأحدها، *إصدار جديد من سينكو*، يحتاج إلى معرفة أحدث إصدار: فحين لا يستطيع التطبيق
أن يسأل الصندوق نفسه (لأنه غير مسجّل الدخول)، يسأل GitHub ‏(`api.github.com`) عن أحدث إصدار من سينكو، مرة كل 6 ساعات على الأكثر.
ولا يسأل الطلب إلا عن ذلك، ولا يذهب معه شيء عنك ولا عن عائلتك ولا عن صندوقك. ويرى GitHub عنوان إنترنت الهاتف كما يراه أي موقع، وتسري
عليه سياسة الخصوصية الخاصة به.

أما التنبيهات الأخرى فلا تنظر في الصندوق إلا والهاتف على شبكة الواي فاي نفسها التي عليها الصندوق. وكل التنبيهات إشعارات يصنعها الهاتف
بنفسه: لا خدمة إشعارات خارجية ولا خادم.

والروابط التي تضغطها (ملاحظات الإصدار، وصفحات المشروع، وصفحة Pi-hole على الصندوق) تُفتح في المتصفح، وفتحها قرارك.

### ما يحفظه التطبيق على الهاتف

كل ما يلي يبقى على هذا الهاتف، ويُحذف حين تحذف التطبيق:

* الصناديق التي استخدمتها: عنوانها واسمها ورقمها (من الصندوق)؛
* جلسة الصندوق، وكلمة مرور الوالدين فقط إن شغّلت *«إبقائي مسجّل الدخول»*: كلتاهما في التخزين الآمن للهاتف (سلسلة مفاتيح iOS،
  والتخزين المشفّر في أندرويد)، على هذا الهاتف وحده، لا في نسخة احتياطية ولا على هاتف آخر. و«تسجيل الخروج» ينسى الجلسة، وإيقاف
  «إبقائي مسجّل الدخول» ينسى كلمة المرور؛
* اختياراتك: اللغة، والتنبيهات المفعّلة، وآخر ما رأته التنبيهات (حتى لا تكرر نفسها)؛
* ما تعرضه الأدوات (الويدجت): سطر الحالة (مثل «الإنترنت متوقف»)، واسم الصندوق، وعدد ما أُوقف اليوم. ولا تعرض الأدوات اسم طفل ولا اسم
  جهاز أبدًا.

### النسخ الاحتياطية

«النسخة الاحتياطية» في «صندوقي» تطلب من الصندوق ملف نسخته الاحتياطية وتسلّمه إلى قائمة المشاركة في الهاتف، وأنت تختار أين يذهب. ويحمل
الملف إعدادات الصندوق، ومنها أجهزة أطفالك وصورة مشفّرة من كلمة مرور الوالدين، فاحتفظ به لنفسك. و«الاستعادة» ترسل ملف نسخة احتياطية تختاره
إلى صندوقك، ولا إلى مكان غيره.

### التجربة

«جرّب بلا صندوق» يفتح التطبيق مع صندوق تجريبي يعيش في ذاكرة التطبيق. ولا يرسل أي طلب على الإطلاق، لا إلى شبكتك ولا إلى الإنترنت، ولا
يحفظ شيئًا بعد أن تخرج منه.

### الأطفال

التطبيق للوالدين. يعرض الأسماء التي أعطيتها لأجهزة أطفالك وما فعله الصندوق لها، مقروءة من صندوقك. ولا يجمع شيئًا عن الأطفال، ولا يرسل
عنهم شيئًا إلى أي مكان.

### ما تقوله بطاقات الخصوصية في المتاجر

**لا تُجمع بيانات** (App Store) و**لا تُجمع بيانات ولا تُشارك** (Google Play): لا يرسل التطبيق أي بيانات إلى المطوّر ولا إلى أي جهة
أخرى. وسؤال GitHub المذكور أعلاه لا يحمل بيانات عنك.

### الأسئلة، والتغييرات

للأسئلة: [github.com/iret33/sinko/issues](https://github.com/iret33/sinko/issues). ويتغير هذا البيان مع التطبيق، علنًا؛ وإن احتاج التطبيق
يومًا إلى إرسال شيء جديد، فإن هذا البيان يتغير أولًا، مع الإصدار الذي يفعل ذلك.

</div>

# Draft: the privacy statement once "Reach from away" ships

*Applied for 1.1.0 to `store/privacy-app.md` and the store drafts (2026-11-27). Kept as the record of what changed. Originally: when that release
is ready, fold these changes into `store/privacy-app.md` (both languages) and the stores' texts, and check the privacy labels again.*

## English

**Replace "In one sentence":**

> **In one sentence:** the app talks to your Sinko box, on your home network, or, if you switch on *Reach from away*, through Sinko's
> relay, which passes along messages that only your phone and your box can read. It sends nothing about you or your family to the project
> or to anyone else. It collects no data: there is no account, no analytics, no advertising and no tracking.

**Change the heading "All control stays on your home network" to "Control at home, and from away if you choose", and add after "Only to
a home address":**

> * **From away, only if you switch it on.** In My box, *Reach from away* pairs this phone with your box while you are at home: the phone
>   makes a key that never leaves its keychain, and the box gives its own. From then on, when the box does not answer on your Wi‑Fi, the app
>   sends its requests through Sinko's relay (`relay.sayedho.me`), encrypted end to end between the phone and the box (the Noise protocol).
>   The relay passes them along and cannot read them: not the password, not the session, not your rules, not what the box answers.
> * **What the relay sees.** Your phone's internet address and your box's, a random number that tells it which box to pass a message to,
>   when, and how many bytes. It keeps counts per hour only (how many messages, how many boxes connected), not addresses, numbers or
>   messages. It needs no account and sets no cookies.
> * **Switching it off.** *Turn off for this phone* tells the box to forget this phone and deletes the phone's key. On the box's own page
>   you can remove any phone.

**"What the stores' privacy labels say":** still "Data not collected": the relay carries messages it cannot read and keeps nothing about
you. Re-check against Apple's and Google's definitions before publishing (data "collected" means kept by the developer beyond the time
needed to serve the request).

## العربية

**بدل «باختصار»:**

> **باختصار:** يتواصل التطبيق مع صندوق سينكو الخاص بك على شبكة بيتك، أو، إن شغّلت *الوصول من خارج البيت*، عبر مُرحِّل سينكو الذي
> ينقل رسائل لا يقرؤها إلا هاتفك وصندوقك. لا يرسل شيئًا عنك أو عن عائلتك إلى المشروع ولا إلى أي جهة أخرى. لا يجمع أي بيانات: لا
> حساب، ولا تحليلات، ولا إعلانات، ولا تتبّع.

**غيّر العنوان «يبقى التحكم كله على شبكة بيتك» إلى «التحكم في البيت، ومن خارجه إن اخترت»، وأضف بعد «إلى عنوان منزلي فقط»:**

> * **من خارج البيت، فقط إن شغّلته.** في «صندوقي»، يربط *الوصول من خارج البيت* هذا الهاتف بصندوقك وأنت في البيت: يصنع الهاتف مفتاحًا
>   لا يغادر سلسلة مفاتيحه أبدًا، ويعطي الصندوق مفتاحه. بعد ذلك، حين لا يجيب الصندوق على شبكة Wi‑Fi، يرسل التطبيق طلباته عبر مُرحِّل
>   سينكو (`relay.sayedho.me`) مشفّرة من طرف إلى طرف بين الهاتف والصندوق (بروتوكول Noise). ينقلها المُرحِّل ولا يستطيع قراءتها: لا كلمة
>   المرور، ولا الجلسة، ولا قواعدك، ولا ما يجيب به الصندوق.
> * **ما يراه المُرحِّل.** عنوان هاتفك على الإنترنت وعنوان صندوقك، ورقمًا عشوائيًا يعرف به إلى أي صندوق ينقل الرسالة، ومتى، وكم بايتًا.
>   لا يحفظ إلا أعدادًا لكل ساعة (كم رسالة، وكم صندوقًا متصلًا)، لا العناوين ولا الأرقام ولا الرسائل. لا يحتاج إلى حساب ولا يضع ملفات
>   تعريف الارتباط.
> * **إيقافه.** *أوقفه لهذا الهاتف* يطلب من الصندوق أن ينسى هذا الهاتف ويحذف مفتاح الهاتف. ومن صفحة الصندوق نفسها يمكنك إزالة أي هاتف.

**«ما تقوله بطاقات الخصوصية في المتاجر»:** تبقى «لا تُجمع بيانات»، بعد التحقق من تعريفات Apple وGoogle قبل النشر.

## The stores' texts that change with it

Each of these says "home network only" today; all of them change in the release that ships *Reach from away* (both languages):

| File (and `store/metadata/version/<v>/` for App Store Connect) | Today | Becomes |
|---|---|---|
| `app-store/*/description.txt`, `google-play/*/full_description.txt`, line 3 | "With the app, on your home Wi‑Fi, you can:" / «بالتطبيق، وأنت على شبكة الواي فاي في بيتك، تستطيع أن:» | "With the app, at home or away, you can:" / «بالتطبيق، في البيت أو خارجه، تستطيع أن:» |
| same files, line 18 | "The app talks only to your box, on your home network. There is no account, no cloud service of ours, …" | "The app talks to your box on your home network, or, if you switch it on, from away through Sinko's relay, which passes along messages only your phone and your box can read. There is no account, no advertising and no tracking, and the app collects no data. …" (Arabic to match) |
| `google-play/*/short_description.txt` | "… on your Wi‑Fi." / «… على شبكة بيتك.» | "… at home or away." / «… في البيت أو خارجه.» |
| `app-store/review_notes.txt`, line 13 | "… so ITSAppUsesNonExemptEncryption is NO." | Rewrite: the app now encrypts with its own standard cryptography (Noise: X25519, ChaCha20‑Poly1305, SHA‑256). Decide the export answer first (likely the mass‑market exemption), and give the reviewers a way to see remote access (the demo has none). |
| `app.json` `ios.config.usesNonExemptEncryption` | `false` | Per that decision. |

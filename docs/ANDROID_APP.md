# تطبيق Generals Arabia لأندرويد

## طريقة التطبيق

اللعبة تُبنى كتطبيق ويب، ثم تُغلّف داخل تطبيق Android باستخدام Capacitor. بذلك تكون واجهة اللعبة واحدة على الويب وداخل APK، ويظل الاتصال والمباراة على Cloudflare.

## الحزمة

- App ID: `com.generalsarabia.game`
- الاسم: Generals Arabia
- الاتجاه المفضل: أفقي.
- البناء الحالي المستهدف: APK تجريبي Debug.
- لا يتطلب تثبيت Godot.

## رابط اللعبة المنشور

https://generals-arabia.mafia-game-d12.workers.dev/

تم نشر نسخة Alpha المحدثة: واجهة الخريطة، الاقتصاد، الوحدات، أوامر الحركة، والمعارك الأولية. APK هو غلاف Capacitor يتصل بهذا الرابط البعيد؛ لذلك يحصل على تحديثات اللعبة المنشورة دون إعادة بناء التطبيق، لكنه يحتاج الإنترنت.

## بناء APK عبر GitHub Actions

1. افتح GitHub Actions في المستودع.
2. شغّل سير العمل **Build Android APK**.
3. أدخل الرابط أعلاه كقيمة `GAME_WEB_URL` إذا طلبه سير العمل.
4. بعد نجاح البناء نزّل artifact باسم `generals-arabia-android-debug`.

## ملاحظات مهمة

- APK الناتج من هذا المسار نسخة Debug للاختبار، وليس إصدار متجر نهائي. آخر بناء ناجح موثق على GitHub Actions: [Build Android APK](https://github.com/hhyc273-lgtm/virtual-wifi-bridge/actions).
- إصدار المتجر يحتاج إعداد توقيع Release وحفظ مفاتيح التوقيع بأمان في GitHub Secrets.
- اتصال الإنترنت مطلوب للنسخة التي تستخدم رابط اللعبة البعيد.
- لا يتم تضمين مفاتيح أو كلمات مرور في المستودع.

# حالة تنفيذ Android

## المنفذ
- تطبيق Kotlin وJetpack Compose بواجهة عربية.
- منتقي الملفات عبر Android Storage Access Framework.
- مكتبة WireGuard Android tunnel الرسمية مضافة كاعتمادية.
- إنشاء مفتاح Curve25519 خاص بالجهاز عبر WireGuard.
- تشفير المفتاح الخاص باستخدام AES-GCM ومفتاح محفوظ في Android Keystore.
- عرض المفتاح العام فقط في الواجهة.
- بناء APK عبر GitHub Actions.

## لم ينفذ بعد
- اختبار استعادة الهوية على جهاز فعلي.
- إنشاء الشبكات والدعوات وإدارة الأعضاء.
- STUN وUDP hole punching.
- ربط Worker بتطبيق Android.
- تشغيل WireGuard tunnel فعلياً من داخل التطبيق.
- Android VpnService/TUN وتمرير حزم IP بين الأقران.
- نقل الملفات عبر الشبكة، التحقق والاستئناف.
- Relay.

## تنبيه
إنشاء هوية الجهاز لا يعني أن الجهاز متصل بشبكة افتراضية. لا يوجد حالياً نفق عامل أو اتصال بين الهواتف.

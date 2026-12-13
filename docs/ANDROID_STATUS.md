# حالة تنفيذ Android — TORN

## المنفذ
- تطبيق Android باستخدام Kotlin وJetpack Compose.
- هوية بصرية جديدة: أبيض وأزرق فاتح ولمسات سوداء.
- شعار مكوّن من ثلاثة خطوط زرقاء مائلة.
- اسم التطبيق الظاهر: TORN.
- منتقي الملفات عبر Android Storage Access Framework.
- مكتبة WireGuard Android tunnel مضافة.
- إنشاء مفتاح Curve25519 وتشفير المفتاح الخاص عبر Android Keystore وAES-GCM.

## لم ينفذ بعد
- إنشاء الشبكات والدعوات وإدارة الأعضاء.
- STUN وUDP hole punching.
- تشغيل WireGuard tunnel فعلياً وAndroid VpnService/TUN.
- تمرير حزم IP بين الأجهزة.
- نقل الملفات الفعلي والاستئناف.
- Relay.

## تنبيه
تحديث الاسم والواجهة لا يعني أن الاتصال أو نفق الشبكة أصبحا عاملين.

# TORN Worker API

عنوان الخدمة:
`https://virtual-wifi-bridge.mafia-game-d12.workers.dev`

## Health
`GET /health`

يعرض حالة الخدمة ومرحلة control plane. لا يعني أن نفق البيانات يعمل.

## إنشاء شبكة
`POST /api/networks`

Body:
```json
{ "publicKey": "WIREGUARD_PUBLIC_KEY", "deviceName": "My Android" }
```

Response يتضمن `networkId` و`ownerToken` و`inviteCode` وIP إداري للمالك. احتفظ بـownerToken بشكل آمن؛ لا يمكن استعادته من الخادم.

## طلب الانضمام
`POST /api/networks/join`

Body:
```json
{ "inviteCode": "NETWORK_ID.INVITE_SECRET", "publicKey": "WIREGUARD_PUBLIC_KEY", "deviceName": "Second phone" }
```

Response يتضمن `memberToken` و`requestId`. يبقى الجهاز pending حتى موافقة المالك.

## إدارة الشبكة
كل المسارات التالية تستخدم `Authorization: Bearer TOKEN`:
- `GET /api/networks/{networkId}/members` — للمالك فقط.
- `POST /api/networks/{networkId}/approve` — Body: `{ "requestId": "..." }`، للمالك.
- `POST /api/networks/{networkId}/reject` — Body: `{ "requestId": "..." }`، للمالك.
- `POST /api/networks/{networkId}/rotate-invite` — للمالك؛ يصدر رمز دعوة جديداً ويبطل السابق.
- `POST /api/networks/{networkId}/remove` — Body: `{ "deviceId": "..." }`، للمالك؛ يسحب عضوية الجهاز ورمزه.
- `GET /api/networks/{networkId}/status` — يتطلب رمز عضوية أو رمز المالك.

## جلسات الإشارة بين جهازين\n- `POST /api/sessions` ينشئ جلسة قصيرة العمر (30 دقيقة) ويعيد `sessionId` و`token` و`websocketUrl`.\n- يشارك المستخدم رمز الجلسة `sessionId.token` مع الجهاز الآخر عبر قناة خاصة. الرمز سرّ مؤقت ويجب عدم نشره علناً.\n- يتصل جهاز بدور `sender` والآخر بدور `receiver` عبر WebSocket.\n- الجلسة تنقل رسائل التفاوض فقط؛ لا تنقل حزم IP أو ملفات.\n\n
## رموز استقبال TORN لمرة واحدة
- `POST /api/pairing/receiver` ينشئ رمزاً عشوائياً من 8 أرقام صالحاً لعشر دقائق، مع بيانات جلسة وبيانات اعتماد خاصة بدور المستقبل.
- `POST /api/pairing/claim` يستقبل `{ "code": "12345678" }` ويستهلك الرمز مرة واحدة فقط، ويعيد بيانات اعتماد منفصلة لدور المرسل.
- محاولات التخمين محدودة لكل عنوان IP، والرمز لا يمنح وحده حق الوصول إلى ملفات الجهاز.
- رسائل WebSocket المسموحة تتضمن `pair-request` و`pair-accept` و`pair-reject` حتى يطلب المرسل الاتصال ويوافق المستقبل أو يرفضه صراحة.
- بيانات اعتماد دور المستقبل لا تعمل بدور المرسل والعكس، وتُرسل عبر ترويسة Authorization بدلاً من تضمينها في عنوان WebSocket.
- smoke test يغطي الإنشاء، الاستهلاك مرة واحدة، رفض إعادة الاستخدام، قبول بيانات الاعتماد حسب الدور، ورسائل طلب الموافقة والقبول.

## الجلسات القديمة
- `POST /api/sessions` ينشئ جلسة signaling قصيرة العمر.
- WebSocket: `/api/sessions/{sessionId}/ws?token=...&role=sender|receiver`.
- رسائل signaling المسموحة: offer, answer, ice, ready, reject, bye.

## الأمان والحدود
- رموز الدعوة والعضوية ورمز المالك تحفظ كبصمات SHA-256 في Durable Object.
- الرموز الأصلية تظهر مرة واحدة في استجابة الإنشاء/الانضمام؛ يخزنها التطبيق محلياً مشفرة.
- الحد الحالي 32 جهازاً لكل شبكة.
- عناوين 10.77.0.x حالياً سجلات إدارية فقط وليست واجهات VPN عاملة.
- لا تمر ملفات أو حزم IP عبر Worker.
- عميل STUN موجود داخل Android لاكتشاف عنوان UDP العام، لكنه لا يتصل بـWorker ولا يتبادل المرشحين مع جهاز آخر.
- لا يوجد TURN أو Relay متصل بالتطبيق حالياً.
- لا توجد مصادقة حسابات أو آلية استعادة token بعد فقدانه حالياً.

## الاختبارات
تحتوي `smoke-test.mjs` على اختبار محلي لمسار إنشاء الشبكة، طلب الانضمام، الموافقة، تخصيص IP الإداري، تدوير الدعوة، وإزالة الجهاز. يتم تشغيله ضمن GitHub Actions.


## Approved peer roster

- `GET /api/networks/{networkId}/peers` requires an approved member bearer token.
- Returns only the network ID and each approved member's public WireGuard key and administrative overlay IP.
- Does not expose device tokens, token hashes, pending requests, or owner secrets.
- Pending, rejected, removed, and unauthenticated callers are denied.

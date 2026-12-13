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
- `GET /api/networks/{networkId}/members` — يتطلب Authorization: Bearer ownerToken.
- `POST /api/networks/{networkId}/approve` — Body: `{ "requestId": "..." }` ويتطلب ownerToken.
- `POST /api/networks/{networkId}/reject` — Body: `{ "requestId": "..." }` ويتطلب ownerToken.
- `GET /api/networks/{networkId}/status` — يتطلب Bearer memberToken أو ownerToken.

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
- لا يوجد TURN أو Relay.
- لا توجد مصادقة حسابات أو آلية استعادة token بعد فقدانه حالياً.

package com.virtualwifibridge

import android.os.Bundle
import android.app.Activity
import android.net.VpnService
import android.net.Uri
import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import android.os.Build
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll

private val TornBlue = Color(0xFF62B6F5)
private val TornBlueDark = Color(0xFF1976C9)
private val TornPaleBlue = Color(0xFFEAF6FF)
private val TornInk = Color(0xFF101820)
private val TornMuted = Color(0xFF607080)
private val TornWhite = Color(0xFFFFFFFF)
private val TornCanvas = Color(0xFFF4F9FD)

data class NetworkMemberUi(val deviceId: String, val display: String)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = TornBlueDark,
                    onPrimary = TornWhite,
                    secondary = TornBlue,
                    background = TornCanvas,
                    surface = TornWhite,
                    onBackground = TornInk,
                    onSurface = TornInk,
                    outline = Color(0xFFD7E4EE)
                )
            ) {
                TornHome()
            }
        }
    }
}

@Composable
private fun TornLogoMark() {
    Row(
        modifier = Modifier.height(38.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        listOf(22, 30, 38).forEach { barWidth ->
            Box(
                modifier = Modifier
                    .width(barWidth.dp)
                    .height(7.dp)
                    .graphicsLayer { rotationZ = -24f }
                    .clip(RoundedCornerShape(8.dp))
                    .background(TornBlue)
            )
        }
    }
}

@Composable
private fun TornCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = TornWhite,
        shape = RoundedCornerShape(22.dp),
        shadowElevation = 2.dp,
        tonalElevation = 1.dp
    ) {
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(11.dp),
            content = content
        )
    }
}

@Composable
private fun TornHome() {
    var joinCode by remember { mutableStateOf("") }
    var selectedFile by remember { mutableStateOf<String?>(null) }
    var selectedFileUri by remember { mutableStateOf<Uri?>(null) }
    var transferStatus by remember { mutableStateOf("نقل الملفات يتطلب مصافحة WireGuard ناجحة.") }
    var transferProgressText by remember { mutableStateOf("لم يبدأ نقل ملف بعد.") }
    var fileReceiverActive by remember { mutableStateOf(false) }
    var devicePublicKey by remember { mutableStateOf<String?>(null) }

    var identityError by remember { mutableStateOf(false) }
    var networkCredentials by remember { mutableStateOf<StoredNetworkCredentials?>(null) }
    var networkStatus by remember { mutableStateOf("لم تنشئ شبكة بعد.") }
    var networkIp by remember { mutableStateOf("") }
    var networkMembers by remember { mutableStateOf(emptyList<NetworkMemberUi>()) }
    var pendingRequests by remember { mutableStateOf(emptyList<Pair<String, String>>()) }
    var networkBusy by remember { mutableStateOf(false) }
    var stunBusy by remember { mutableStateOf(false) }
    var stunStatus by remember { mutableStateOf("لم يتم فحص مسار UDP بعد.") }
    var signalingCode by remember { mutableStateOf("") }
    var signalingStatus by remember { mutableStateOf("لا توجد جلسة اتصال نشطة.") }
    var signalingClient by remember { mutableStateOf<SignalingClient?>(null) }
    var udpProbe by remember { mutableStateOf<UdpPeerProbe?>(null) }
    var localUdpCandidate by remember { mutableStateOf<UdpCandidate?>(null) }
    var remoteUdpCandidate by remember { mutableStateOf<UdpCandidate?>(null) }
    var udpStatus by remember { mutableStateOf("بانتظار اتصال الجهازين بقناة الإشارة.") }
    var udpAttemptStarted by remember { mutableStateOf(false) }
    var udpAttemptInProgress by remember { mutableStateOf(false) }
    var udpDiscoveryInProgress by remember { mutableStateOf(false) }
    var remotePeerEndpoint by remember { mutableStateOf<String?>(null) }
    var localUdpPort by remember { mutableStateOf<Int?>(null) }
    var remotePublicKey by remember { mutableStateOf<String?>(null) }
    var remoteOverlayIp by remember { mutableStateOf<String?>(null) }
    var vpnStatus by remember { mutableStateOf("نفق WireGuard غير مشغّل.") }
    var vpnDiagnostics by remember { mutableStateOf("لا توجد إحصاءات اتصال بعد.") }
    var pendingWireGuardConfig by remember { mutableStateOf<String?>(null) }
    var tunnelNeedsRefresh by remember { mutableStateOf(false) }
    var tunnelRefreshAwaitingUdp by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val identityStore = remember(context) { DeviceIdentityStore(context) }
    val networkApi = remember { NetworkApi() }
    val vpnController = remember(context) { WireGuardTunnelController.get(context) }
    val scope = rememberCoroutineScope()

    val vpnPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val config = pendingWireGuardConfig
        pendingWireGuardConfig = null
        if (result.resultCode == Activity.RESULT_OK && config != null) {
            scope.launch {
                vpnStatus = "تم منح إذن VPN. جارٍ تشغيل WireGuard..."
                try {
                    withContext(Dispatchers.IO) { vpnController.start(config) }
                    vpnStatus = "تم تشغيل واجهة WireGuard. نتحقق الآن من المصافحة وحركة البيانات."
                } catch (error: Exception) {
                    vpnStatus = error.message ?: "تعذر تشغيل نفق WireGuard."
                }
            }
        } else {
            vpnStatus = "لم يتم منح إذن VPN؛ لم يبدأ النفق."
        }
    }

    DisposableEffect(signalingClient) {
        onDispose { signalingClient?.close() }
    }
    DisposableEffect(udpProbe) {
        onDispose { udpProbe?.close() }
    }
    LaunchedEffect(Unit) {
        while (true) {
            transferStatus = FileTransferService.statusSnapshot
            transferProgressText = FileTransferService.progressSnapshot
            fileReceiverActive = FileTransferService.isReceiverActive
            delay(1000)
        }
    }

    LaunchedEffect(tunnelNeedsRefresh, tunnelRefreshAwaitingUdp, remotePeerEndpoint, localUdpPort, remotePublicKey, remoteOverlayIp) {
        if (tunnelNeedsRefresh && tunnelRefreshAwaitingUdp && vpnController.isRunning() &&
            remotePeerEndpoint != null && localUdpPort != null &&
            remotePublicKey != null && remoteOverlayIp != null) {
            try {
                vpnStatus = "عاد اتصال الإشارة. جارٍ تحديث مسار WireGuard تلقائياً..."
                val localKey = withContext(Dispatchers.IO) {
                    identityStore.readPrivateKeyBase64ForTunnel()
                }
                val config = WireGuardConfigFactory.build(
                    privateKeyBase64 = localKey,
                    localOverlayIp = networkIp,
                    listenPort = localUdpPort!!,
                    remotePublicKeyBase64 = remotePublicKey!!,
                    remoteOverlayIp = remoteOverlayIp!!,
                    remoteEndpoint = remotePeerEndpoint!!
                )
                WireGuardConfigFactory.validate(config)
                udpProbe?.close()
                udpProbe = null
                withContext(Dispatchers.IO) { vpnController.stop() }
                delay(300)
                withContext(Dispatchers.IO) { vpnController.start(config) }
                vpnStatus = "تم تحديث نقطة اتصال WireGuard بعد عودة الشبكة. ننتظر المصافحة من جديد."
                tunnelNeedsRefresh = false
                tunnelRefreshAwaitingUdp = false
            } catch (error: Exception) {
                vpnStatus = (error.message ?: "تعذر تحديث نفق WireGuard تلقائياً.") +
                    " أوقف النفق وأعد تشغيله يدوياً إذا استمرت المشكلة."
                tunnelNeedsRefresh = false
                tunnelRefreshAwaitingUdp = false
            }
        }
    }

    LaunchedEffect(vpnController, remotePublicKey) {
        while (true) {
            try {
                if (vpnController.isRunning()) {
                    val stats = withContext(Dispatchers.IO) {
                        vpnController.diagnostics(remotePublicKey)
                    }
                    val handshake = if (stats.latestHandshakeEpochMillis <= 0L) {
                        "لم تكتمل مصافحة WireGuard بعد"
                    } else {
                        "آخر مصافحة: " + android.text.format.DateFormat.format(
                            "yyyy-MM-dd HH:mm:ss",
                            java.util.Date(stats.latestHandshakeEpochMillis)
                        )
                    }
                    vpnDiagnostics = "${handshake} • استقبال: ${stats.rxBytes} بايت • إرسال: ${stats.txBytes} بايت"
                } else {
                    vpnDiagnostics = "واجهة VPN متوقفة."
                }
            } catch (error: Exception) {
                vpnDiagnostics = error.message ?: "تعذر قراءة إحصاءات WireGuard."
            }
            delay(2000)
        }
    }

    fun startUdpAttemptIfReady(client: SignalingClient) {
        val probe = udpProbe ?: return
        val remote = remoteUdpCandidate ?: return
        if (udpAttemptStarted) return
        udpAttemptStarted = true
        udpAttemptInProgress = true
        udpStatus = "تم تبادل العناوين. جارٍ اختبار اتصال UDP مباشر موثّق..."
        scope.launch {
            try {
                val peer = withContext(Dispatchers.IO) { probe.connectTo(remote) }
                udpAttemptInProgress = false
                remotePeerEndpoint = peer
                localUdpPort = probe.localPort
                udpStatus = "نجح تبادل UDP الموثّق مع الطرف الآخر ($peer). احتفظنا بمنفذ الجهاز لاستخدامه عند بدء WireGuard."
                signalingStatus = "قناة الإشارة وUDP تعملان بين الجهازين."
            } catch (error: Exception) {
                udpStatus = error.message ?: "فشل اختبار UDP المباشر."
                udpAttemptInProgress = false
                udpAttemptStarted = false
                val latestCandidate = remoteUdpCandidate
                if (latestCandidate != null && latestCandidate != remote && udpProbe === probe) {
                    startUdpAttemptIfReady(client)
                }
            }
        }
    }

    fun beginUdpDiscovery(session: SignalingSession, client: SignalingClient) {
        udpDiscoveryInProgress = true
        if (tunnelNeedsRefresh) tunnelRefreshAwaitingUdp = true
        udpProbe?.close()
        udpProbe = null
        localUdpCandidate = null
        remoteUdpCandidate = null
        remotePeerEndpoint = null
        localUdpPort = null
        remotePublicKey = null
        remoteOverlayIp = null
        udpAttemptStarted = false
        udpAttemptInProgress = false
        udpStatus = "جارٍ اكتشاف عنوان UDP مع إبقاء المقبس نفسه مفتوحاً..."
        scope.launch {
            try {
                val result = withContext(Dispatchers.IO) {
                    val probe = UdpPeerProbe(session.sessionId, session.token)
                    try { probe to probe.discoverCandidate() }
                    catch (error: Exception) { probe.close(); throw error }
                }
                udpProbe = result.first
                udpDiscoveryInProgress = false
                localUdpCandidate = result.second
                val sent = client.send("ice", org.json.JSONObject()
                    .put("candidate", result.second.toString()).put("protocol", "udp"))
                val localKey = devicePublicKey
                val credentials = networkCredentials
                if (localKey != null && credentials != null &&
                    networkIp.matches(Regex("^10\\.77\\.0\\.(?:[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-4])$"))) {
                    client.send("ready", org.json.JSONObject()
                        .put("networkId", credentials.networkId)
                        .put("publicKey", localKey)
                        .put("overlayIp", networkIp))
                }
                udpStatus = if (sent) "تم اكتشاف عنوان UDP وإرساله للطرف الآخر. بانتظار عنوانه..."
                    else "اكتُشف عنوان UDP لكن تعذر إرساله عبر قناة الإشارة."
                startUdpAttemptIfReady(client)
            } catch (error: Exception) {
                udpDiscoveryInProgress = false
                udpStatus = error.message ?: "تعذر اكتشاف عنوان UDP."
            }
        }
    }

    suspend fun handleRemoteReady(payload: org.json.JSONObject?) {
        val publicKey = payload?.optString("publicKey").orEmpty()
        val overlayIp = payload?.optString("overlayIp").orEmpty()
        val remoteNetworkId = payload?.optString("networkId").orEmpty()
        val credentials = networkCredentials
        if (credentials == null || remoteNetworkId != credentials.networkId) {
            signalingStatus = "رفضنا هوية الطرف الآخر لأن الجهازين لا يعلنان الانتماء إلى الشبكة نفسها."
            return
        }
        if (!publicKey.matches(Regex("^[A-Za-z0-9+/]{43}=$")) ||
            !overlayIp.matches(Regex("^10\\.77\\.0\\.(?:[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-4])$")) ||
            overlayIp == networkIp) {
            signalingStatus = "بيانات هوية WireGuard أو عنوان الطرف الآخر غير صالحة."
            return
        }
        try {
            val roster = withContext(Dispatchers.IO) { networkApi.getPeers(credentials) }
            val peers = roster.optJSONArray("peers")
            val registered = peers != null && (0 until peers.length()).any { index ->
                val peer = peers.getJSONObject(index)
                peer.optString("publicKey") == publicKey && peer.optString("ipAddress") == overlayIp
            }
            if (!registered || roster.optString("networkId") != credentials.networkId) {
                signalingStatus = "رفضنا المفتاح والعنوان؛ الجهاز غير موجود ضمن أعضاء الشبكة المقبولين."
                return
            }
            remotePublicKey = publicKey
            remoteOverlayIp = overlayIp
            signalingStatus = "تم التحقق من هوية WireGuard للطرف الآخر عبر سجل أعضاء الشبكة."
        } catch (error: Exception) {
            signalingStatus = error.message ?: "تعذر التحقق من عضوية الطرف الآخر."
        }
    }

    suspend fun refreshNetworkState(credentials: StoredNetworkCredentials) {
        val status = withContext(Dispatchers.IO) { networkApi.getStatus(credentials) }
        networkIp = status.optString("ipAddress")
        networkStatus = when (status.optString("status")) {
            "approved" -> "تم قبول هذا الجهاز وتخصيص عنوان IP افتراضي. يلزم نجاح الاتصال المباشر لإثبات مرور البيانات."
            "rejected" -> "تم رفض طلب الانضمام من مالك الشبكة."
            else -> "طلب الانضمام قيد انتظار موافقة مالك الشبكة."
        }
        if (credentials.isOwner) {
            val data = withContext(Dispatchers.IO) { networkApi.getMembers(credentials) }
            val members = data.optJSONArray("members")
            networkMembers = if (members == null) emptyList() else
                (0 until members.length()).map { index ->
                    val item = members.getJSONObject(index)
                    NetworkMemberUi(item.optString("deviceId"), "${item.optString("deviceName")} — ${item.optString("ipAddress")}")
                }
            val pending = data.optJSONArray("pendingRequests")
            pendingRequests = if (pending == null) emptyList() else
                (0 until pending.length()).map { index ->
                    val item = pending.getJSONObject(index)
                    item.optString("requestId") to item.optString("deviceName")
                }
        }
    }

    LaunchedEffect(Unit) {
        try {
            devicePublicKey = withContext(Dispatchers.IO) {
                identityStore.getOrCreatePublicKey()
            }
        } catch (_: Exception) {
            identityError = true
        }
    }

    LaunchedEffect(devicePublicKey) {
        if (devicePublicKey != null) {
            try {
                val saved = withContext(Dispatchers.IO) { identityStore.loadNetworkCredentials() }
                networkCredentials = saved
                if (saved != null) refreshNetworkState(saved)
            } catch (error: Exception) {
                networkStatus = error.message ?: "تعذر استعادة بيانات الشبكة."
            }
        }
    }

    val filePicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            try {
                context.contentResolver.takePersistableUriPermission(
                    uri,
                    android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                // Some document providers do not offer persistable grants.
            }
        }
        selectedFileUri = uri
        selectedFile = uri?.lastPathSegment ?: if (uri != null) "تم اختيار الملف" else null
    }

    Surface(modifier = Modifier.fillMaxSize(), color = TornCanvas) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 22.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center
            ) {
                TornLogoMark()
                Spacer(Modifier.width(12.dp))
                Text(
                    text = "TORN",
                    color = TornInk,
                    fontSize = 30.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = 3.sp
                )
            }
            Text(
                text = "شبكتك الخاصة، أينما كانت أجهزتك",
                color = TornMuted,
                fontSize = 14.sp
            )

            TornCard {
                Text("هوية هذا الجهاز", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(
                    text = when {
                        identityError -> "تعذر إنشاء الهوية الآمنة. لم يتم إنشاء مفتاح بديل."
                        devicePublicKey == null -> "جارٍ إنشاء هوية تشفير محلية..."
                        else -> "المفتاح العام لهذا الجهاز:"
                    },
                    color = TornMuted,
                    fontSize = 13.sp
                )
                if (devicePublicKey != null) {
                    Text(
                        text = devicePublicKey!!,
                        color = TornInk,
                        fontSize = 11.sp
                    )
                }
                Surface(
                    color = TornPaleBlue,
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Text(
                        text = "المفتاح الخاص محفوظ مشفّراً على الهاتف ولا يظهر هنا.",
                        modifier = Modifier.padding(11.dp),
                        color = TornBlueDark,
                        fontSize = 12.sp
                    )
                }
            }


            TornCard {
                Text("الشبكة الخاصة", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(networkStatus, color = TornMuted, fontSize = 13.sp)
                if (networkIp.isNotBlank()) {
                    Text("عنوان IP الافتراضي: $networkIp", color = TornInk, fontWeight = FontWeight.SemiBold)
                }
                if (networkCredentials?.isOwner == true && !networkCredentials?.inviteCode.isNullOrBlank()) {
                    Text("رمز دعوة الأجهزة:", color = TornMuted, fontSize = 12.sp)
                    Text(networkCredentials?.inviteCode.orEmpty(), color = TornBlueDark, fontSize = 13.sp)
                }
                if (networkCredentials == null) {
                    Button(
                        onClick = {
                            scope.launch {
                                networkBusy = true
                                try {
                                    val key = devicePublicKey ?: error("هوية الجهاز لم تجهز بعد.")
                                    val result = withContext(Dispatchers.IO) {
                                        networkApi.createNetwork(key, Build.MODEL ?: "Android")
                                    }
                                    val credentials = StoredNetworkCredentials(
                                        networkId = result.getString("networkId"),
                                        token = result.getString("ownerToken"),
                                        isOwner = true,
                                        inviteCode = result.getString("inviteCode"),
                                        requestId = null
                                    )
                                    withContext(Dispatchers.IO) { identityStore.saveNetworkCredentials(credentials) }
                                    networkCredentials = credentials
                                    refreshNetworkState(credentials)
                                } catch (error: Exception) {
                                    networkStatus = error.message ?: "تعذر إنشاء الشبكة."
                                } finally {
                                    networkBusy = false
                                }
                            }
                        },
                        enabled = !networkBusy && devicePublicKey != null,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = TornBlueDark, contentColor = TornWhite)
                    ) {
                        Text(if (networkBusy) "جارٍ إنشاء الشبكة..." else "إنشاء شبكة خاصة")
                    }
                    OutlinedTextField(
                        value = joinCode,
                        onValueChange = { joinCode = it.take(64) },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        label = { Text("رمز دعوة الشبكة") },
                        placeholder = { Text("أدخل الرمز الذي أرسله لك صاحب الشبكة") }
                    )
                    Button(
                        onClick = {
                            scope.launch {
                                networkBusy = true
                                try {
                                    val key = devicePublicKey ?: error("هوية الجهاز لم تجهز بعد.")
                                    val result = withContext(Dispatchers.IO) {
                                        networkApi.joinNetwork(joinCode, key, Build.MODEL ?: "Android")
                                    }
                                    val credentials = StoredNetworkCredentials(
                                        networkId = result.getString("networkId"),
                                        token = result.getString("memberToken"),
                                        isOwner = false,
                                        inviteCode = null,
                                        requestId = result.getString("requestId")
                                    )
                                    withContext(Dispatchers.IO) { identityStore.saveNetworkCredentials(credentials) }
                                    networkCredentials = credentials
                                    refreshNetworkState(credentials)
                                } catch (error: Exception) {
                                    networkStatus = error.message ?: "تعذر إرسال طلب الانضمام."
                                } finally {
                                    networkBusy = false
                                }
                            }
                        },
                        enabled = !networkBusy && devicePublicKey != null && joinCode.isNotBlank(),
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Text("طلب الانضمام إلى الشبكة")
                    }
                } else {
                    Button(
                        onClick = {
                            scope.launch {
                                networkBusy = true
                                try {
                                    refreshNetworkState(networkCredentials!!)
                                } catch (error: Exception) {
                                    networkStatus = error.message ?: "تعذر تحديث حالة الشبكة."
                                } finally {
                                    networkBusy = false
                                }
                            }
                        },
                        enabled = !networkBusy,
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Text(if (networkBusy) "جارٍ التحديث..." else "تحديث حالة الشبكة")
                    }
                    if (networkCredentials?.isOwner == true) {
                        Button(
                            onClick = {
                                scope.launch {
                                    networkBusy = true
                                    try {
                                        val result = withContext(Dispatchers.IO) {
                                            networkApi.rotateInvite(networkCredentials!!)
                                        }
                                        val updated = networkCredentials!!.copy(inviteCode = result.getString("inviteCode"))
                                        withContext(Dispatchers.IO) { identityStore.saveNetworkCredentials(updated) }
                                        networkCredentials = updated
                                        networkStatus = "تم إصدار رمز دعوة جديد وإبطال الرمز السابق."
                                    } catch (error: Exception) {
                                        networkStatus = error.message ?: "تعذر تجديد رمز الدعوة."
                                    } finally {
                                        networkBusy = false
                                    }
                                }
                            },
                            enabled = !networkBusy,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Text("تجديد رمز الدعوة")
                        }
                    }
                    if (networkMembers.isNotEmpty()) {
                        Text("أجهزة الشبكة", color = TornBlueDark, fontWeight = FontWeight.Bold)
                        networkMembers.forEach { member ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(member.display, modifier = Modifier.weight(1f), color = TornInk, fontSize = 13.sp)
                                if (member.deviceId != "owner" && networkCredentials?.isOwner == true) {
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                networkBusy = true
                                                try {
                                                    withContext(Dispatchers.IO) {
                                                        networkApi.removeMember(networkCredentials!!, member.deviceId)
                                                    }
                                                    refreshNetworkState(networkCredentials!!)
                                                    networkStatus = "تم سحب صلاحية الجهاز من الشبكة."
                                                } catch (error: Exception) {
                                                    networkStatus = error.message ?: "تعذر إزالة الجهاز."
                                                } finally {
                                                    networkBusy = false
                                                }
                                            }
                                        },
                                        enabled = !networkBusy
                                    ) {
                                        Text("إزالة")
                                    }
                                }
                            }
                        }
                    }
                    if (pendingRequests.isNotEmpty()) {
                        Text("طلبات الانضمام", color = TornBlueDark, fontWeight = FontWeight.Bold)
                        pendingRequests.forEach { (requestId, deviceName) ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(deviceName, modifier = Modifier.weight(1f), color = TornInk, fontSize = 13.sp)
                                Button(
                                    onClick = {
                                        scope.launch {
                                            networkBusy = true
                                            try {
                                                withContext(Dispatchers.IO) {
                                                    networkApi.approve(networkCredentials!!, requestId)
                                                }
                                                refreshNetworkState(networkCredentials!!)
                                            } catch (error: Exception) {
                                                networkStatus = error.message ?: "تعذرت الموافقة على الجهاز."
                                            } finally {
                                                networkBusy = false
                                            }
                                        }
                                    },
                                    enabled = !networkBusy
                                ) {
                                    Text("قبول")
                                }
                                Button(
                                    onClick = {
                                        scope.launch {
                                            networkBusy = true
                                            try {
                                                withContext(Dispatchers.IO) {
                                                    networkApi.reject(networkCredentials!!, requestId)
                                                }
                                                refreshNetworkState(networkCredentials!!)
                                            } catch (error: Exception) {
                                                networkStatus = error.message ?: "تعذر رفض الطلب."
                                            } finally {
                                                networkBusy = false
                                            }
                                        }
                                    },
                                    enabled = !networkBusy
                                ) {
                                    Text("رفض")
                                }
                            }
                        }
                    }
                }
                Text(
                    "إدارة الشبكة والدعوات متصلة بالخادم. عنوان IP مخصص إدارياً؛ أما مرور البيانات فيعتمد على نجاح اتصال WireGuard بين الجهازين.",
                    color = TornMuted,
                    fontSize = 11.sp
                )
            }

            TornCard {
                Text("ربط جهازين", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(
                    "أنشئ جلسة مؤقتة على الجهاز الأول، ثم شارك رمزها مع الجهاز الثاني عبر قناة خاصة. الجلسة صالحة لمدة 30 دقيقة.",
                    color = TornMuted,
                    fontSize = 12.sp
                )
                OutlinedTextField(
                    value = signalingCode,
                    onValueChange = { signalingCode = it.take(100) },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("رمز جلسة الجهاز الآخر") },
                    placeholder = { Text("معرّف الجلسة.الرمز السري") },
                    minLines = 2
                )
                Text(signalingStatus, color = TornInk, fontSize = 13.sp)
                Button(
                    onClick = {
                        scope.launch {
                            signalingStatus = "جارٍ إنشاء جلسة آمنة مؤقتة..."
                            try {
                                val response = withContext(Dispatchers.IO) { networkApi.createSignalingSession() }
                                val session = SignalingSession.fromJson(response)
                                signalingCode = session.shareCode()
                                signalingStatus = "تم إنشاء الجلسة. شارك الرمز مع الجهاز الثاني خلال 30 دقيقة."
                            } catch (error: Exception) {
                                signalingStatus = error.message ?: "تعذر إنشاء جلسة الإشارة."
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp)
                ) { Text("إنشاء جلسة وربط جهاز آخر") }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            try {
                                val session = SignalingSession.fromShareCode(signalingCode)
                                signalingClient?.close()
                                val client = SignalingClient(session, SignalRole.INITIATOR, object : SignalingClient.Listener {
                                    override fun onConnected() {
                                        signalingStatus = "اتصل الجهاز بخادم الإشارة. جارٍ بدء فحص UDP..."
                                        beginUdpDiscovery(session, signalingClient ?: return)
                                    }
                                    override fun onSignal(type: String, payload: org.json.JSONObject?) {
                                        scope.launch {
                                            when (type) {
                                                "ice" -> try {
                                                    val candidate = UdpCandidate.parse(payload?.getString("candidate") ?: "")
                                                    val changed = candidate != remoteUdpCandidate
                                                    remoteUdpCandidate = candidate
                                                    udpStatus = "وصل عنوان UDP للطرف الآخر. جارٍ تجهيز الاتصال..."
                                                    signalingStatus = "تم تبادل مرشحي الاتصال."
                                                    if (vpnController.isRunning() && udpProbe == null && !udpDiscoveryInProgress) {
                                                        tunnelNeedsRefresh = true
                                                        beginUdpDiscovery(session, signalingClient ?: return@launch)
                                                    } else {
                                                        if (changed && !udpAttemptInProgress) udpAttemptStarted = false
                                                        signalingClient?.let { startUdpAttemptIfReady(it) }
                                                    }
                                                } catch (error: Exception) {
                                                    udpStatus = error.message ?: "وصل عنوان UDP غير صالح."
                                                }
                                                "ready" -> handleRemoteReady(payload)
                                                "bye" -> signalingStatus = "أنهى الجهاز الآخر جلسة الاتصال."
                                                "reject" -> signalingStatus = "رفض الجهاز الآخر محاولة الاتصال."
                                                else -> signalingStatus = "وصلت رسالة تفاوض $type."
                                            }
                                        }
                                    }
                                    override fun onDisconnected(reason: String) {
                                        if (reason.contains("ستتم إعادة المحاولة") && vpnController.isRunning()) {
                                            tunnelNeedsRefresh = true
                                        }
                                        signalingStatus = reason
                                    }
                                })
                                signalingClient = client
                                client.connect()
                                signalingStatus = "جارٍ الاتصال بدور الجهاز الأول..."
                            } catch (error: Exception) {
                                signalingStatus = error.message ?: "رمز الجلسة غير صالح."
                            }
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp)
                    ) { Text("اتصال كجهاز أول") }
                    Button(
                        onClick = {
                            try {
                                val session = SignalingSession.fromShareCode(signalingCode)
                                signalingClient?.close()
                                val client = SignalingClient(session, SignalRole.RESPONDER, object : SignalingClient.Listener {
                                    override fun onConnected() {
                                        signalingStatus = "اتصل الجهاز بخادم الإشارة. جارٍ بدء فحص UDP..."
                                        beginUdpDiscovery(session, signalingClient ?: return)
                                    }
                                    override fun onSignal(type: String, payload: org.json.JSONObject?) {
                                        scope.launch {
                                            when (type) {
                                                "ice" -> try {
                                                    val candidate = UdpCandidate.parse(payload?.getString("candidate") ?: "")
                                                    val changed = candidate != remoteUdpCandidate
                                                    remoteUdpCandidate = candidate
                                                    udpStatus = "وصل عنوان UDP للطرف الآخر. جارٍ تجهيز الاتصال..."
                                                    signalingStatus = "تم تبادل مرشحي الاتصال."
                                                    if (vpnController.isRunning() && udpProbe == null && !udpDiscoveryInProgress) {
                                                        tunnelNeedsRefresh = true
                                                        beginUdpDiscovery(session, signalingClient ?: return@launch)
                                                    } else {
                                                        if (changed && !udpAttemptInProgress) udpAttemptStarted = false
                                                        signalingClient?.let { startUdpAttemptIfReady(it) }
                                                    }
                                                } catch (error: Exception) {
                                                    udpStatus = error.message ?: "وصل عنوان UDP غير صالح."
                                                }
                                                "ready" -> handleRemoteReady(payload)
                                                "bye" -> signalingStatus = "أنهى الجهاز الآخر جلسة الاتصال."
                                                "reject" -> signalingStatus = "رفض الجهاز الآخر محاولة الاتصال."
                                                else -> signalingStatus = "وصلت رسالة تفاوض $type."
                                            }
                                        }
                                    }
                                    override fun onDisconnected(reason: String) { signalingStatus = reason }
                                })
                                signalingClient = client
                                client.connect()
                                signalingStatus = "جارٍ الاتصال بدور الجهاز الثاني..."
                            } catch (error: Exception) {
                                signalingStatus = error.message ?: "رمز الجلسة غير صالح."
                            }
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp)
                    ) { Text("اتصال كجهاز ثانٍ") }
                }
                Button(
                    onClick = {
                        val key = devicePublicKey
                        if (key == null || !networkIp.matches(Regex("^10\\.77\\.0\\.(?:[1-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-4])$"))) {
                            signalingStatus = "يجب أن يكون الجهاز مقبولاً في الشبكة الخاصة أولاً حتى يشارك هويته الافتراضية."
                        } else {
                            val credentials = networkCredentials
                            val sent = credentials != null && signalingClient?.send("ready", org.json.JSONObject()
                                .put("networkId", credentials.networkId)
                                .put("publicKey", key).put("overlayIp", networkIp)) == true
                            signalingStatus = if (sent) "أُرسلت هوية WireGuard وعنوان الشبكة للطرف الآخر." else "اتصل بالجلسة أولاً قبل إرسال الهوية."
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    enabled = signalingClient != null,
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = TornBlue, contentColor = TornInk)
                ) { Text("إرسال إشارة اختبار") }
                Text(
                    "هذه الخطوة تختبر قناة تبادل الرسائل فقط؛ لا تنشئ نفق VPN ولا تنقل ملفات أو حزم IP. لا تشارك رمز الجلسة علناً.",
                    color = TornMuted,
                    fontSize = 11.sp
                )
            }

            TornCard {
                Text("اختبار الاتصال المباشر بين الجهازين", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(
                    "بعد اتصال الجهازين بجلسة الإشارة، يحاول التطبيق اكتشاف عنوان UDP العام وتبادلهما، ثم تنفيذ اختبار UDP موثّق باستخدام المقبس نفسه.",
                    color = TornMuted,
                    fontSize = 12.sp
                )
                Text("هذا الجهاز: ${localUdpCandidate ?: "لم يُكتشف بعد"}", color = TornInk, fontSize = 12.sp)
                Text("الجهاز الآخر: ${remoteUdpCandidate ?: "بانتظار المرشح"}", color = TornInk, fontSize = 12.sp)
                Text(udpStatus, color = TornBlueDark, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                Text(
                    "نجاح الاختبار يثبت تبادل حزم UDP موثّقة فقط. لا يعني تشغيل WireGuard أو تمرير حزم IP أو نقل الملفات، وقد تفشل المحاولة مع بعض أنواع NAT.",
                    color = TornMuted,
                    fontSize = 11.sp
                )
            }

            TornCard {
                Text("نفق WireGuard الحقيقي", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(
                    "يمكن تشغيل واجهة VPN باستخدام مكتبة WireGuard الرسمية. يجب أن يكون الجهازان مقبولين في الشبكة، وأن ينجح اختبار UDP على الطرفين قبل بدء النفق.",
                    color = TornMuted,
                    fontSize = 12.sp
                )
                Text("عنوان هذا الجهاز: ${networkIp.ifBlank { "غير متوفر" }}", color = TornInk, fontSize = 12.sp)
                Text("عنوان الطرف الآخر: ${remoteOverlayIp ?: "بانتظار الهوية"}", color = TornInk, fontSize = 12.sp)
                Text("منفذ UDP المحلي المحجوز: ${localUdpPort ?: "غير جاهز"}", color = TornInk, fontSize = 12.sp)
                Text("نقطة الطرف الآخر: ${remotePeerEndpoint ?: "لم يكتمل الاختبار"}", color = TornInk, fontSize = 12.sp)
                Text(vpnStatus, color = TornBlueDark, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                Text(vpnDiagnostics, color = TornInk, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                Text(
                    "حالة الواجهة UP لا تعني نجاح الاتصال. نعتبر المصافحة مثبتة عند ظهور وقت مصافحة مسجل، وتظل عدادات الإرسال والاستقبال دليلاً إضافياً على حركة البيانات.",
                    color = TornMuted,
                    fontSize = 11.sp
                )
                Button(
                    onClick = {
                        scope.launch {
                            try {
                                val localKey = withContext(Dispatchers.IO) {
                                    identityStore.readPrivateKeyBase64ForTunnel()
                                }
                                val localIp = networkIp
                                val remoteKey = remotePublicKey ?: error("لم تصل هوية WireGuard للطرف الآخر.")
                                val remoteIp = remoteOverlayIp ?: error("لم يصل عنوان الشبكة الافتراضي للطرف الآخر.")
                                val endpoint = remotePeerEndpoint ?: error("يجب نجاح اختبار UDP المباشر أولاً.")
                                val listenPort = localUdpPort ?: error("منفذ UDP المحلي غير جاهز.")
                                val config = WireGuardConfigFactory.build(
                                    privateKeyBase64 = localKey,
                                    localOverlayIp = localIp,
                                    listenPort = listenPort,
                                    remotePublicKeyBase64 = remoteKey,
                                    remoteOverlayIp = remoteIp,
                                    remoteEndpoint = endpoint
                                )
                                WireGuardConfigFactory.validate(config)
                                val probe = udpProbe
                                probe?.close()
                                udpProbe = null
                                pendingWireGuardConfig = config
                                val permissionIntent = VpnService.prepare(context)
                                if (permissionIntent == null) {
                                    pendingWireGuardConfig = null
                                    vpnStatus = "إذن VPN موجود. جارٍ تشغيل WireGuard..."
                                    withContext(Dispatchers.IO) { vpnController.start(config) }
                                    vpnStatus = "تم تشغيل واجهة WireGuard. نتحقق الآن من المصافحة وحركة البيانات."
                                } else {
                                    vpnStatus = "بانتظار موافقتك على طلب Android لتشغيل VPN."
                                    vpnPermissionLauncher.launch(permissionIntent)
                                }
                            } catch (error: Exception) {
                                vpnStatus = error.message ?: "تعذر تجهيز نفق WireGuard."
                            }
                        }
                    },
                    enabled = networkIp.isNotBlank() && remoteOverlayIp != null &&
                        remotePublicKey != null && remotePeerEndpoint != null &&
                        localUdpPort != null && !vpnController.isRunning(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp)
                ) { Text("طلب إذن Android وتشغيل WireGuard") }
                Button(
                    onClick = {
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { vpnController.stop() }
                                tunnelNeedsRefresh = false
                                tunnelRefreshAwaitingUdp = false
                                vpnStatus = "تم إيقاف نفق WireGuard."
                            } catch (error: Exception) {
                                vpnStatus = error.message ?: "تعذر إيقاف نفق WireGuard."
                            }
                        }
                    },
                    enabled = vpnController.isRunning(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = TornBlue, contentColor = TornInk)
                ) { Text("إيقاف نفق WireGuard") }
                Text(
                    "شغّل النفق على الجهازين بعد نجاح UDP عند كليهما. قد لا ينجح المسار مع بعض أنواع NAT؛ كما أن تشغيل الواجهة وحده لا يثبت اكتمال المصافحة أو مرور البيانات.",
                    color = TornMuted,
                    fontSize = 11.sp
                )
            }

            TornCard {
                Text("نقل الملفات عبر الشبكة الخاصة", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(
                    selectedFile ?: "اختر ملفاً لإرساله إلى الجهاز المتصل. الملفات المستلمة تحفظ في مجلد تنزيلات TORN الخاص بالتطبيق.",
                    color = TornMuted,
                    fontSize = 13.sp
                )
                Text(transferStatus, color = TornInk, fontSize = 12.sp)
                Text(transferProgressText, color = TornBlueDark, fontSize = 12.sp, fontWeight = FontWeight.Medium)
                Button(
                    onClick = { filePicker.launch(arrayOf("*/*")) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = TornBlue, contentColor = TornInk)
                ) { Text("اختيار ملف للإرسال", fontWeight = FontWeight.Bold) }
                Button(
                    onClick = {
                        scope.launch {
                            try {
                                val peerKey = remotePublicKey ?: error("لم يتم التحقق من هوية الجهاز الآخر.")
                                val stats = withContext(Dispatchers.IO) { vpnController.diagnostics(peerKey) }
                                val handshakeSeen = stats.latestHandshakeEpochMillis > 0L
                                require(stats.isRunning && handshakeSeen) {
                                    "لم تُسجل مصافحة WireGuard بعد. شغّل النفق على الجهازين أولاً."
                                }
                                if (fileReceiverActive) {
                                    val stopIntent = Intent(context, FileTransferService::class.java).apply {
                                        action = FileTransferService.ACTION_STOP_RECEIVER
                                    }
                                    context.startService(stopIntent)
                                    fileReceiverActive = false
                                    transferStatus = "جارٍ إيقاف استقبال الملفات..."
                                } else {
                                    val peerIp = remoteOverlayIp ?: error("عنوان الطرف الآخر غير متوفر.")
                                    val startIntent = Intent(context, FileTransferService::class.java).apply {
                                        action = FileTransferService.ACTION_START_RECEIVER
                                        putExtra(FileTransferService.EXTRA_LOCAL_IP, networkIp)
                                        putExtra(FileTransferService.EXTRA_PEER_IP, peerIp)
                                    }
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        context.startForegroundService(startIntent)
                                    } else {
                                        context.startService(startIntent)
                                    }
                                    fileReceiverActive = true
                                    transferProgressText = "بانتظار ملف وارد."
                                    transferStatus = "جارٍ تشغيل الاستقبال في الخلفية..."
                                }
                            } catch (error: Exception) {
                                transferStatus = error.message ?: "تعذر تشغيل استقبال الملفات."
                            }
                        }
                    },
                    enabled = remotePublicKey != null && vpnController.isRunning(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp)
                ) { Text(if (!fileReceiverActive) "تشغيل استقبال الملفات في الخلفية" else "إيقاف استقبال الملفات") }
                Button(
                    onClick = {
                        val uri = selectedFileUri
                        val peerIp = remoteOverlayIp
                        if (uri == null || peerIp == null) {
                            transferStatus = "اختر ملفاً وتأكد من التحقق من الجهاز الآخر."
                        } else {
                            scope.launch {
                                transferStatus = "جارٍ فحص مصافحة WireGuard وتجهيز الملف..."
                                try {
                                    val stats = withContext(Dispatchers.IO) { vpnController.diagnostics(remotePublicKey) }
                                    val handshakeSeen = stats.latestHandshakeEpochMillis > 0L
                                    require(stats.isRunning && handshakeSeen) {
                                        "لم تُسجل مصافحة WireGuard بعد. شغّل النفق على الجهازين أولاً."
                                    }
                                    val sendIntent = Intent(context, FileTransferService::class.java).apply {
                                        action = FileTransferService.ACTION_SEND_FILE
                                        putExtra(FileTransferService.EXTRA_FILE_URI, uri.toString())
                                        putExtra(FileTransferService.EXTRA_PEER_IP, peerIp)
                                    }
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        context.startForegroundService(sendIntent)
                                    } else {
                                        context.startService(sendIntent)
                                    }
                                    transferProgressText = "سيستمر الإرسال في الخلفية."
                                    transferStatus = "بدأ إرسال الملف عبر خدمة TORN."
                                } catch (error: Exception) {
                                    transferStatus = error.message ?: "فشل نقل الملف."
                                }
                            }
                        }
                    },
                    enabled = selectedFileUri != null && remoteOverlayIp != null && vpnController.isRunning(),
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = TornBlue, contentColor = TornInk)
                ) { Text("إرسال إلى الجهاز الآخر") }
                Text(
                    "النقل يستخدم TCP داخل عنوان WireGuard الخاص، ويستمر في الخلفية بإشعار دائم حتى اكتماله. يستأنف من آخر بايت محفوظ عند إعادة المحاولة، وتُفحص بصمة SHA-256 قبل اعتماد الملف. شغّل الاستقبال على الجهاز الآخر أولاً.",
                    color = TornMuted,
                    fontSize = 11.sp
                )
            }

            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = TornPaleBlue,
                shape = RoundedCornerShape(15.dp)
            ) {
                Text(
                    text = "TORN يجهز شبكة WireGuard خاصة ونقل ملفات مشفراً بين الأعضاء المقبولين. نجاح الاتصال الفعلي يعتمد على اكتمال المصافحة ومرور الحزم بين الجهازين.",
                    modifier = Modifier.padding(14.dp),
                    color = TornBlueDark,
                    fontSize = 13.sp
                )
            }
            Text(
                "شبكة خاصة مشفّرة • اتصال مباشر أولاً",
                color = TornMuted,
                fontSize = 12.sp
            )
        }
    }
}

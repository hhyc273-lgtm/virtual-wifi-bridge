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
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.Job
import android.os.Build
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll

private val TornBlue = Color(0xFF62B6F5)
private val TornBlueDark = Color(0xFF1976C9)
private val TornPaleBlue = Color(0xFFEAF6FF)
private val TornInk = Color(0xFF101820)
private val TornMuted = Color(0xFF607080)
private val TornWhite = Color(0xFFFFFFFF)
private val TornCanvas = Color(0xFF071827)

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
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                    TornHome()
                }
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
    var homeScreen by remember { mutableStateOf("home") }
    var showDiagnostics by remember { mutableStateOf(false) }
    var senderCode by remember { mutableStateOf("") }
    var sendStarted by remember { mutableStateOf(false) }
    var isClaimingPairing by remember { mutableStateOf(false) }
    var isCreatingPairing by remember { mutableStateOf(false) }
    var pairRequestResolved by remember { mutableStateOf(false) }
    var pairRequestJob by remember { mutableStateOf<Job?>(null) }
    var tunnelStartAttempted by remember { mutableStateOf(false) }
    var joinCode by remember { mutableStateOf("") }
    var selectedFile by remember { mutableStateOf<String?>(null) }
    var selectedFileUri by remember { mutableStateOf<Uri?>(null) }
    var selectedFileUris by remember { mutableStateOf(emptyList<Uri>()) }
    var transferStatus by remember { mutableStateOf("بانتظار بدء النقل.") }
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
    var pairingCode by remember { mutableStateOf("") }
    var pairingStatus by remember { mutableStateOf("أنشئ رمز استقبال على الجهاز الذي سيستقبل الملفات.") }
    var incomingPairRequest by remember { mutableStateOf(false) }
    var pairedReceiverSide by remember { mutableStateOf(false) }
    var activePairSession by remember { mutableStateOf<SignalingSession?>(null) }
    var signalingStatus by remember { mutableStateOf("لا توجد جلسة اتصال نشطة.") }
    var signalingClient by remember { mutableStateOf<SignalingClient?>(null) }
    var udpProbe by remember { mutableStateOf<UdpPeerProbe?>(null) }
    var localUdpCandidate by remember { mutableStateOf<UdpCandidate?>(null) }
    var remoteUdpCandidate by remember { mutableStateOf<UdpCandidate?>(null) }
    var remoteUdpCandidates by remember { mutableStateOf(emptyList<UdpCandidate>()) }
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
    val clipboardManager = context.getSystemService(android.content.ClipboardManager::class.java)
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
            vpnStatus = "لم يتم منح الإذن اللازم للاتصال."
            pairingStatus = "لم يتم منح الإذن. اضغط إعادة المحاولة للمتابعة."
        }
    }

    // Capture the exact client owned by this effect. Reading the mutable
    // signalingClient state inside onDispose can close the newly assigned client
    // when the key changes, immediately tearing down a fresh WebSocket.
    val signalingClientForDisposal = signalingClient
    DisposableEffect(signalingClientForDisposal) {
        onDispose {
            signalingClientForDisposal?.let {
                DiagnosticLog.record("app", "signaling_effect_dispose", "capturedClient=true")
                it.close()
            }
        }
    }
    // Capture the exact UDP probe owned by this effect. Reading the mutable
    // udpProbe state from onDispose can close a newer probe after recomposition,
    // mirroring the WebSocket lifecycle bug fixed above.
    val udpProbeForDisposal = udpProbe
    DisposableEffect(udpProbeForDisposal) {
        onDispose {
            udpProbeForDisposal?.let {
                DiagnosticLog.record("app", "udp_probe_effect_dispose", "probe=${System.identityHashCode(it)}")
                it.close()
            }
        }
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
        val candidates = remoteUdpCandidates.ifEmpty { listOfNotNull(remoteUdpCandidate) }
        if (candidates.isEmpty() || udpAttemptStarted) return
        DiagnosticLog.record("udp", "udp_probe_connect_start", "probe=${System.identityHashCode(probe)} candidates=${candidates.joinToString(",")}")
        udpAttemptStarted = true
        udpAttemptInProgress = true
        udpStatus = "نجرب عناوين الشبكة المحلية أولاً، ثم العنوان الخارجي عند الحاجة..."
        scope.launch {
            try {
                var connectedPeer: String? = null
                val failures = mutableListOf<String>()
                for (candidate in candidates) {
                    try {
                        val timeout = if (candidate.isPrivateNetworkAddress()) 4_000L else 12_000L
                        DiagnosticLog.record("udp", "udp_candidate_attempt", "candidate=$candidate timeoutMs=$timeout")
                        connectedPeer = withContext(Dispatchers.IO) { probe.connectTo(candidate, timeout) }
                        DiagnosticLog.record("udp", "udp_candidate_success", "candidate=$candidate peer=$connectedPeer")
                        break
                    } catch (error: Exception) {
                        failures += "$candidate: ${error.message ?: error.javaClass.simpleName}"
                        DiagnosticLog.record("udp", "udp_candidate_failure", "candidate=$candidate error=${error.javaClass.simpleName}")
                    }
                }
                val peer = connectedPeer ?: throw IllegalStateException(
                    failures.joinToString(" | ").ifBlank { "لم ينجح أي عنوان UDP مرشح." }
                )
                DiagnosticLog.record("udp", "udp_probe_connect_success", "probe=${System.identityHashCode(probe)} peer=$peer")
                udpAttemptInProgress = false
                remotePeerEndpoint = peer
                localUdpPort = probe.localPort
                udpStatus = "نجح الاتصال المباشر مع الطرف الآخر ($peer)."
                signalingStatus = "قناة الإشارة وUDP تعملان بين الجهازين."
            } catch (error: Exception) {
                DiagnosticLog.record("udp", "udp_probe_connect_failure", "probe=${System.identityHashCode(probe)} error=${error.javaClass.simpleName} message=${error.message}")
                udpStatus = error.message ?: "فشل اختبار UDP المباشر."
                udpAttemptInProgress = false
                udpAttemptStarted = false
                if (remoteUdpCandidates != candidates && udpProbe === probe) {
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
        // Preserve the peer's ICE candidates while refreshing our local socket.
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
                    try {
                        Triple(probe, probe.discoverCandidate(), probe.discoverLocalCandidates())
                    } catch (error: Exception) {
                        probe.close()
                        throw error
                    }
                }
                udpProbe = result.first
                DiagnosticLog.record("udp", "udp_probe_created", "probe=${System.identityHashCode(result.first)} localPort=${result.first.localPort}")
                udpDiscoveryInProgress = false
                localUdpCandidate = result.second
                val candidatesToSend = (result.third + result.second).distinctBy { it.host }
                DiagnosticLog.record("udp", "udp_local_candidates", "count=${result.third.size} candidates=${result.third.joinToString(",")}")
                DiagnosticLog.record("udp", "udp_stun_candidate", "probe=${System.identityHashCode(result.first)} candidate=${result.second}")
                val candidateArray = org.json.JSONArray().apply {
                    candidatesToSend.forEach { put(it.toString()) }
                }
                val sent = client.send("ice", org.json.JSONObject()
                    .put("candidate", result.second.toString())
                    .put("candidates", candidateArray)
                    .put("protocol", "udp"))
                val localKey = devicePublicKey
                val activeSessionId = activePairSession?.sessionId ?: session.sessionId
                if (localKey != null && networkIp.matches(Regex("^10\\.77\\.0\\.[12]$"))) {
                    client.send("ready", org.json.JSONObject()
                        .put("networkId", activeSessionId)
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
        val remoteSessionId = payload?.optString("networkId").orEmpty()
        val session = activePairSession
        val expectedRemoteIp = if (pairedReceiverSide) "10.77.0.2" else "10.77.0.1"
        if (session == null || remoteSessionId != session.sessionId) {
            signalingStatus = "تعذر التحقق من جلسة الجهاز الآخر."
            return
        }
        if (!publicKey.matches(Regex("^[A-Za-z0-9+/]{43}=$")) || overlayIp != expectedRemoteIp) {
            signalingStatus = "تعذر التحقق من الجهاز الآخر."
            return
        }
        remotePublicKey = publicKey
        remoteOverlayIp = overlayIp
        signalingStatus = "تم التحقق من الجهاز الآخر."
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
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        uris.forEach { uri ->
            try {
                context.contentResolver.takePersistableUriPermission(
                    uri,
                    android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                // Some document providers do not offer persistable grants.
            }
        }
        selectedFileUris = (selectedFileUris + uris).distinctBy { it.toString() }
        selectedFileUri = selectedFileUris.firstOrNull()
        selectedFile = if (selectedFileUris.isEmpty()) null else "تم اختيار ${selectedFileUris.size} ملف"
    }


    fun connectPairedSession(session: SignalingSession, role: SignalRole, receiverSide: Boolean) {
        DiagnosticLog.clear()
        DiagnosticLog.record(role.wireValue, "pair_session_connect_start", "receiverSide=$receiverSide")
        pairRequestJob?.cancel()
        pairRequestJob = null
        pairRequestResolved = false
        signalingClient?.close()
        incomingPairRequest = false
        activePairSession = session
        pairedReceiverSide = receiverSide
        tunnelStartAttempted = false
        networkIp = if (receiverSide) "10.77.0.1" else "10.77.0.2"
        remoteUdpCandidate = null
        remoteUdpCandidates = emptyList()
        localUdpCandidate = null
        remotePeerEndpoint = null
        localUdpPort = null
        remotePublicKey = null
        remoteOverlayIp = null
        udpAttemptStarted = false
        udpAttemptInProgress = false
        val client = SignalingClient(session, role, object : SignalingClient.Listener {
            override fun onConnected() {
                DiagnosticLog.record(role.wireValue, "app_on_connected")
                if (receiverSide) {
                    val readySent = signalingClient?.send("receiver-ready") == true
                    pairingStatus = if (readySent) "الرمز جاهز. الاتصال بالخادم مستقر وبانتظار طلب المرسل."
                        else "تم فتح القناة لكن تعذر تأكيد جاهزية الاستقبال. جارٍ إعادة الاتصال..."
                } else {
                    // The receiver may still be opening its WebSocket after the
                    // sender claims the code. Retry until the receiver responds.
                    pairRequestJob?.cancel()
                    pairRequestJob = scope.launch {
                        repeat(15) {
                            if (pairRequestResolved) return@launch
                            val sent = signalingClient?.send(
                                "pair-request",
                                org.json.JSONObject().put("deviceName", Build.MODEL ?: "جهاز Android")
                            ) == true
                            if (sent) pairingStatus = "أُرسل طلب الاتصال. ننتظر موافقة الجهاز المستقبل..."
                            delay(2000)
                        }
                        if (!pairRequestResolved) {
                            pairingStatus = "لم يصل رد الجهاز المستقبل. افتح شاشة الاستقبال وأنشئ رمزاً جديداً ثم حاول مجدداً."
                        }
                        pairRequestJob = null
                    }
                }
            }

            override fun onSignal(type: String, payload: org.json.JSONObject?) {
                scope.launch {
                    when (type) {
                        "pair-request" -> {
                            DiagnosticLog.record(role.wireValue, "pair_request_handler", "receiverSide=$receiverSide")
                            if (receiverSide && !pairRequestResolved) {
                                // Possession of the short-lived receiver code is the
                                // receiver's authorization. Accept automatically so the
                                // hidden approval card cannot block the transfer flow.
                                pairRequestResolved = true
                                incomingPairRequest = false
                                val name = payload?.optString("deviceName").orEmpty().ifBlank { "الجهاز الآخر" }
                                val accepted = signalingClient?.send("pair-accept") == true
                                DiagnosticLog.record(role.wireValue, "pair_accept_send_result", "queued=$accepted")
                                if (accepted) {
                                    pairingStatus = "تم الاتصال مع $name. جارٍ تجهيز النقل تلقائياً..."
                                    beginUdpDiscovery(session, signalingClient ?: return@launch)
                                } else {
                                    pairRequestResolved = false
                                    pairingStatus = "وصل طلب الاتصال لكن تعذر تأكيده. أعد إنشاء رمز الاستقبال وحاول مجدداً."
                                }
                            }
                        }
                        "pair-accept" -> {
                            DiagnosticLog.record(role.wireValue, "pair_accept_handler", "receiverSide=$receiverSide")
                            if (!receiverSide) {
                                pairRequestResolved = true
                                pairRequestJob?.cancel()
                                pairRequestJob = null
                                pairingStatus = "تمت الموافقة. جارٍ تجهيز الاتصال المباشر..."
                                beginUdpDiscovery(session, signalingClient ?: return@launch)
                            }
                        }
                        "pair-reject" -> {
                            if (!receiverSide) {
                                pairRequestResolved = true
                                pairRequestJob?.cancel()
                                pairRequestJob = null
                                pairingStatus = "رفض الجهاز المستقبل طلب الاتصال."
                            }
                        }
                        "ice" -> try {
                            val receivedArray = payload?.optJSONArray("candidates")
                            val candidates = if (receivedArray != null) {
                                (0 until receivedArray.length()).mapNotNull { index ->
                                    try { UdpCandidate.parse(receivedArray.getString(index)) }
                                    catch (_: Exception) { null }
                                }
                            } else {
                                listOf(UdpCandidate.parse(payload?.getString("candidate") ?: ""))
                            }
                            require(candidates.isNotEmpty()) { "لم يصل أي عنوان اتصال صالح." }
                            val changed = candidates != remoteUdpCandidates
                            remoteUdpCandidates = candidates
                            remoteUdpCandidate = candidates.first()
                            udpStatus = "وصلت ${candidates.size} عناوين اتصال للطرف الآخر. سنجرب العنوان المحلي أولاً..."
                            if (vpnController.isRunning() && udpProbe == null && !udpDiscoveryInProgress) {
                                tunnelNeedsRefresh = true
                                beginUdpDiscovery(session, signalingClient ?: return@launch)
                            } else {
                                if (changed && !udpAttemptInProgress) udpAttemptStarted = false
                                signalingClient?.let { startUdpAttemptIfReady(it) }
                            }
                        } catch (error: Exception) {
                            udpStatus = error.message ?: "وصل عنوان اتصال غير صالح."
                        }
                        "ready" -> handleRemoteReady(payload)
                        "bye" -> pairingStatus = "أنهى الجهاز الآخر جلسة الاتصال."
                        "reject" -> pairingStatus = "رفض الجهاز الآخر محاولة الاتصال."
                    }
                }
            }

            override fun onDisconnected(reason: String) {
                pairingStatus = reason
                if (reason.contains("ستتم إعادة المحاولة") && vpnController.isRunning()) {
                    tunnelNeedsRefresh = true
                }
            }
        })
        signalingClient = client
        client.connect()
    }

    LaunchedEffect(remotePublicKey, remotePeerEndpoint, remoteOverlayIp, localUdpPort, networkIp, vpnStatus) {
        if (remotePublicKey != null && remotePeerEndpoint != null && remoteOverlayIp != null &&
            localUdpPort != null && networkIp.isNotBlank() && !vpnController.isRunning() && !tunnelStartAttempted) {
            tunnelStartAttempted = true
            try {
                val localKey = withContext(Dispatchers.IO) { identityStore.readPrivateKeyBase64ForTunnel() }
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
                val permissionIntent = VpnService.prepare(context)
                if (permissionIntent == null) {
                    withContext(Dispatchers.IO) { vpnController.start(config) }
                    vpnStatus = "تم تجهيز الاتصال."
                } else {
                    pendingWireGuardConfig = config
                    vpnPermissionLauncher.launch(permissionIntent)
                }
            } catch (error: Exception) {
                pairingStatus = "تعذر تجهيز الاتصال. أعد المحاولة."
                vpnStatus = error.message ?: "Tunnel setup failed"
            }
        }
    }

    LaunchedEffect(remoteOverlayIp, pairedReceiverSide, vpnStatus, fileReceiverActive) {
        if (pairedReceiverSide && remoteOverlayIp != null && vpnController.isRunning() && !fileReceiverActive) {
            try {
                val startIntent = Intent(context, FileTransferService::class.java).apply {
                    action = FileTransferService.ACTION_START_RECEIVER
                    putExtra(FileTransferService.EXTRA_LOCAL_IP, networkIp)
                    putExtra(FileTransferService.EXTRA_PEER_IP, remoteOverlayIp)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(startIntent) else context.startService(startIntent)
                fileReceiverActive = true
                transferStatus = "أنت جاهز لاستقبال الملفات."
            } catch (_: Exception) {
                transferStatus = "تعذر تشغيل الاستقبال. أعد المحاولة."
            }
        }
    }

    LaunchedEffect(remoteOverlayIp, vpnStatus, homeScreen, sendStarted) {
        if (homeScreen == "progress" && !pairedReceiverSide && remoteOverlayIp != null &&
            vpnController.isRunning() && !sendStarted && selectedFileUris.isNotEmpty()) {
            sendStarted = true
            try {
                var handshakeReady = false
                repeat(25) {
                    if (!handshakeReady) {
                        val stats = withContext(Dispatchers.IO) { vpnController.diagnostics(remotePublicKey) }
                        handshakeReady = stats.isRunning && stats.latestHandshakeEpochMillis > 0L
                        if (!handshakeReady) delay(1000)
                    }
                }
                require(handshakeReady)
                val sendIntent = Intent(context, FileTransferService::class.java).apply {
                    action = FileTransferService.ACTION_SEND_FILES
                    putStringArrayListExtra(FileTransferService.EXTRA_FILE_URIS, ArrayList(selectedFileUris.map { it.toString() }))
                    putExtra(FileTransferService.EXTRA_PEER_IP, remoteOverlayIp)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(sendIntent) else context.startService(sendIntent)
                transferStatus = "بدأ إرسال الملفات."
            } catch (_: Exception) {
                transferStatus = "تعذر بدء الإرسال. حاول مرة أخرى."
                pairingStatus = "تعذر بدء الإرسال."
            }
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF071827)) {
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                TornLogoMark()
                Spacer(Modifier.width(12.dp))
                Text("TORN", color = Color.White, fontSize = 30.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 4.sp)
            }
            Text("انقل ملفاتك مباشرة بين أجهزتك", color = Color(0xFFB5C8D8), fontSize = 14.sp)

            when (homeScreen) {
                "home" -> {
                    Spacer(Modifier.height(24.dp))
                    Surface(Modifier.fillMaxWidth(), color = Color(0xFF102B40), shape = RoundedCornerShape(26.dp)) {
                        Column(Modifier.padding(22.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                            Text("ماذا تريد أن تفعل؟", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                            Button(
                                onClick = { selectedFileUris = emptyList(); selectedFileUri = null; selectedFile = null; senderCode = ""; sendStarted = false; homeScreen = "send" },
                                modifier = Modifier.fillMaxWidth().height(64.dp), shape = RoundedCornerShape(18.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF8DEBFF), contentColor = Color(0xFF071827))
                            ) { Text("إرسال", fontSize = 19.sp, fontWeight = FontWeight.Bold) }
                            Button(
                                onClick = { homeScreen = "receive" },
                                modifier = Modifier.fillMaxWidth().height(64.dp), shape = RoundedCornerShape(18.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965), contentColor = Color.White)
                            ) { Text("استقبال", fontSize = 19.sp, fontWeight = FontWeight.Bold) }
                        }
                    }
                    Spacer(Modifier.weight(1f))
                    Text("TORN", color = Color(0xFF52738B), fontSize = 12.sp, letterSpacing = 2.sp)
                }

                "send" -> {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Button(onClick = { homeScreen = "home" }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))) { Text("رجوع") }
                        Spacer(Modifier.width(12.dp))
                        Text("إرسال الملفات", color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    }
                    Text("اختر الملفات التي تريد إرسالها", color = Color(0xFFB5C8D8), fontSize = 14.sp)
                    Button(
                        onClick = { filePicker.launch(arrayOf("*/*")) },
                        modifier = Modifier.fillMaxWidth().height(58.dp),
                        shape = RoundedCornerShape(18.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF8DEBFF), contentColor = Color(0xFF071827))
                    ) { Text("اختيار الملفات", fontSize = 17.sp, fontWeight = FontWeight.Bold) }
                    Surface(Modifier.fillMaxWidth(), color = Color(0xFF102B40), shape = RoundedCornerShape(16.dp)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(if (selectedFileUris.isEmpty()) "لم تختر ملفات بعد" else "تم اختيار ${selectedFileUris.size} ملف", color = Color.White, fontWeight = FontWeight.SemiBold)
                            if (selectedFileUris.isNotEmpty()) {
                                Text(selectedFile ?: "", color = Color(0xFFB5C8D8), fontSize = 12.sp)
                                Button(onClick = { selectedFileUris = emptyList(); selectedFileUri = null; selectedFile = null }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))) { Text("مسح الاختيار") }
                            }
                        }
                    }
                    Button(
                        onClick = { homeScreen = "code" },
                        enabled = selectedFileUris.isNotEmpty(),
                        modifier = Modifier.fillMaxWidth().height(56.dp),
                        shape = RoundedCornerShape(16.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF8DEBFF), contentColor = Color(0xFF071827))
                    ) { Text("متابعة", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
                }

                "code" -> {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Button(onClick = { homeScreen = "send" }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))) { Text("رجوع") }
                        Spacer(Modifier.width(12.dp))
                        Text("رمز الاستقبال", color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    }
                    Surface(Modifier.fillMaxWidth(), color = Color(0xFF102B40), shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text("أدخل الرمز الذي يظهر على الجهاز الآخر", color = Color(0xFFB5C8D8), fontSize = 14.sp)
                            Text(
                                if (selectedFileUris.isEmpty()) "لم يتم تحديد ملفات. ارجع واختر ملفاً أولاً."
                                else "تم تجهيز ${selectedFileUris.size} ملف للإرسال.",
                                color = if (selectedFileUris.isEmpty()) Color(0xFFFFC18A) else Color(0xFF8DEBFF),
                                fontSize = 13.sp
                            )
                            OutlinedTextField(
                                value = senderCode, onValueChange = { senderCode = it.filter(Char::isDigit).take(8) },
                                modifier = Modifier.fillMaxWidth(), singleLine = true,
                                label = { Text("رمز الجهاز المستقبل") }, placeholder = { Text("أدخل الرمز المكوّن من 8 أرقام") }
                            )
                            Text(pairingStatus, color = Color(0xFFB5C8D8), fontSize = 13.sp)
                            Button(
                                onClick = {
                                    scope.launch {
                                        isClaimingPairing = true
                                        pairingStatus = "جارٍ التحقق من الرمز وطلب موافقة الجهاز الآخر..."
                                        try {
                                            val session = withContext(Dispatchers.IO) { networkApi.claimReceiverPairing(senderCode) }
                                            connectPairedSession(session, SignalRole.INITIATOR, false)
                                            pairingStatus = "تم إرسال طلب الاتصال. انتظر موافقة الجهاز الآخر."
                                            homeScreen = "progress"
                                        } catch (error: Exception) {
                                            pairingStatus = error.message ?: "تعذر استخدام الرمز. أنشئ رمزاً جديداً على الجهاز المستقبل."
                                        } finally {
                                            isClaimingPairing = false
                                        }
                                    }
                                },
                                enabled = !isClaimingPairing && selectedFileUris.isNotEmpty() && senderCode.length == 8 && devicePublicKey != null,
                                modifier = Modifier.fillMaxWidth().height(56.dp), shape = RoundedCornerShape(16.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF8DEBFF), contentColor = Color(0xFF071827))
                            ) { Text(if (isClaimingPairing) "جارٍ الاتصال..." else "طلب الاتصال والإرسال", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
                        }
                    }
                }
                "receive" -> {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Button(onClick = { homeScreen = "home" }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))) { Text("رجوع") }
                        Spacer(Modifier.width(12.dp))
                        Text("استقبال الملفات", color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    }
                    Surface(Modifier.fillMaxWidth(), color = Color(0xFF102B40), shape = RoundedCornerShape(22.dp)) {
                        Column(Modifier.padding(22.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text("رمز الاستقبال", color = Color(0xFFB5C8D8), fontSize = 14.sp)
                            if (pairingCode.isNotBlank() && pairedReceiverSide) {
                                Text(pairingCode, color = Color(0xFF8DEBFF), fontSize = 38.sp, fontWeight = FontWeight.ExtraBold, letterSpacing = 7.sp)
                                Text("شارك الرمز مع الشخص الذي سيرسل الملفات", color = Color(0xFFB5C8D8), fontSize = 13.sp)
                                Button(onClick = { clipboardManager?.setPrimaryClip(android.content.ClipData.newPlainText("TORN code", pairingCode)) }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))) { Text("نسخ الرمز") }
                                Button(
                                    onClick = {
                                        scope.launch {
                                            isCreatingPairing = true
                                            pairingStatus = "جارٍ إنشاء رمز استقبال جديد..."
                                            try {
                                                signalingClient?.close()
                                                signalingClient = null
                                                incomingPairRequest = false
                                                val invitation = withContext(Dispatchers.IO) { networkApi.createReceiverPairing() }
                                                pairingCode = invitation.code
                                                connectPairedSession(invitation.session, SignalRole.RESPONDER, true)
                                                pairingStatus = "تم إنشاء رمز جديد. بانتظار طلب الاتصال."
                                            } catch (error: Exception) {
                                                pairingStatus = error.message ?: "تعذر إنشاء رمز جديد. حاول مجدداً."
                                            } finally {
                                                isCreatingPairing = false
                                            }
                                        }
                                    },
                                    enabled = !isCreatingPairing && devicePublicKey != null,
                                    modifier = Modifier.fillMaxWidth().height(48.dp), shape = RoundedCornerShape(14.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965), contentColor = Color.White)
                                ) { Text(if (isCreatingPairing) "جارٍ إنشاء الرمز..." else "إنشاء رمز جديد") }
                            } else {
                                Text("أنشئ رمزاً مؤقتاً لاستقبال الملفات", color = Color.White, fontSize = 16.sp)
                                Button(
                                    onClick = {
                                        scope.launch {
                                            isCreatingPairing = true
                                            pairingStatus = "جارٍ تجهيز الاستقبال..."
                                            try {
                                                val invitation = withContext(Dispatchers.IO) { networkApi.createReceiverPairing() }
                                                pairingCode = invitation.code
                                                connectPairedSession(invitation.session, SignalRole.RESPONDER, true)
                                                pairingStatus = "رمزك جاهز. بانتظار طلب الاتصال."
                                            } catch (error: Exception) {
                                                pairingStatus = error.message ?: "تعذر إنشاء رمز الاستقبال. حاول مجدداً."
                                            } finally {
                                                isCreatingPairing = false
                                            }
                                        }
                                    },
                                    enabled = !isCreatingPairing && devicePublicKey != null,
                                    modifier = Modifier.fillMaxWidth().height(54.dp), shape = RoundedCornerShape(16.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF8DEBFF), contentColor = Color(0xFF071827))
                                ) { Text(if (isCreatingPairing) "جارٍ تجهيز الرمز..." else "إنشاء رمز استقبال", fontWeight = FontWeight.Bold) }
                            }
                        }
                    }
                    Text(if (fileReceiverActive) "الاستقبال يعمل، ويمكنك تصغير التطبيق." else pairingStatus, color = Color(0xFFB5C8D8), fontSize = 13.sp)
                }

                else -> {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Button(
                            onClick = {
                                pairRequestJob?.cancel(); pairRequestJob = null
                                signalingClient?.send("bye"); signalingClient?.close(); signalingClient = null
                                activePairSession = null; incomingPairRequest = false; homeScreen = "home"
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))
                        ) { Text("إلغاء") }
                        Spacer(Modifier.width(12.dp))
                        Text("حالة النقل", color = Color.White, fontSize = 21.sp, fontWeight = FontWeight.Bold)
                    }
                    Surface(Modifier.fillMaxWidth(), color = Color(0xFF102B40), shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text(pairingStatus, color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Bold)
                            Text(transferProgressText, color = Color(0xFF8DEBFF), fontSize = 13.sp)
                            if (transferStatus.contains("جارٍ") || transferProgressText.contains("%")) {
                                androidx.compose.material3.LinearProgressIndicator(Modifier.fillMaxWidth(), color = Color(0xFF8DEBFF), trackColor = Color(0xFF294A60))
                            }
                            Text(transferStatus, color = Color(0xFFB5C8D8), fontSize = 13.sp)
                            if (pairingStatus.contains("تعذر") || pairingStatus.contains("فشل") || pairingStatus.contains("لم يتم منح")) {
                                Button(onClick = { sendStarted = false; tunnelStartAttempted = false; homeScreen = if (pairedReceiverSide) "receive" else "progress" }, modifier = Modifier.fillMaxWidth()) { Text("إعادة المحاولة") }
                            }
                        }
                    }
                }
            }

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(
                    onClick = { showDiagnostics = !showDiagnostics },
                    modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))
                ) { Text(if (showDiagnostics) "إخفاء التشخيصات" else "عرض التشخيصات") }
                Button(
                    onClick = {
                        val diagnosticSummary = buildString {
                            appendLine("TORN — تشخيص الاتصال")
                            appendLine("UDP: $udpStatus")
                            appendLine("VPN / WireGuard: $vpnStatus")
                            appendLine("المصافحة وحركة البيانات: $vpnDiagnostics")
                            appendLine()
                            append(DiagnosticLog.copyText())
                        }
                        clipboardManager?.setPrimaryClip(
                            android.content.ClipData.newPlainText("TORN diagnostics", diagnosticSummary)
                        )
                        showDiagnostics = true
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1D4965))
                ) { Text("نسخ التشخيصات") }
            }
            if (showDiagnostics) {
                val handshakeText = vpnDiagnostics.substringBefore(" • استقبال:")
                    .ifBlank { "لا توجد معلومات عن المصافحة بعد." }
                val trafficText = vpnDiagnostics.substringAfter(" • استقبال:", "")
                    .let { if (it.isBlank()) "لا توجد بيانات حركة بعد." else "استقبال: $it" }

                Surface(Modifier.fillMaxWidth(), color = Color(0xFF102B40), shape = RoundedCornerShape(16.dp)) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("تشخيص الاتصال", color = Color(0xFF8DEBFF), fontSize = 15.sp, fontWeight = FontWeight.Bold)

                        Text("1. اتصال UDP المباشر", color = Color(0xFF8DEBFF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text(udpStatus, color = Color(0xFFD7E7F2), fontSize = 12.sp)

                        Text("2. حالة نفق VPN / WireGuard", color = Color(0xFF8DEBFF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text(vpnStatus, color = Color(0xFFD7E7F2), fontSize = 12.sp)

                        Text("3. مصافحة WireGuard", color = Color(0xFF8DEBFF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text(handshakeText, color = Color(0xFFD7E7F2), fontSize = 12.sp)

                        Text("4. حركة البيانات RX / TX", color = Color(0xFF8DEBFF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text(trafficText, color = Color(0xFFD7E7F2), fontSize = 12.sp)

                        androidx.compose.material3.HorizontalDivider(color = Color(0xFF294A60))
                        Text("سجل أحداث الاتصال", color = Color(0xFF8DEBFF), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        Text(
                            DiagnosticLog.entries.takeLast(30).joinToString("\n").ifBlank { "لا توجد أحداث مسجلة بعد." },
                            color = Color(0xFFD7E7F2),
                            fontSize = 10.sp
                        )
                    }
                }
            }
        }
    }
}

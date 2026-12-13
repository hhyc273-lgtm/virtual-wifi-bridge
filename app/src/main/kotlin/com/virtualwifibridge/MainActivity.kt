package com.virtualwifibridge

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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

private val TornBlue = Color(0xFF62B6F5)
private val TornBlueDark = Color(0xFF1976C9)
private val TornPaleBlue = Color(0xFFEAF6FF)
private val TornInk = Color(0xFF101820)
private val TornMuted = Color(0xFF607080)
private val TornWhite = Color(0xFFFFFFFF)
private val TornCanvas = Color(0xFFF4F9FD)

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
private fun TornCard(content: @Composable () -> Unit) {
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
    var devicePublicKey by remember { mutableStateOf<String?>(null) }
    var identityError by remember { mutableStateOf(false) }
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        try {
            devicePublicKey = withContext(Dispatchers.IO) {
                DeviceIdentityStore(context).getOrCreatePublicKey()
            }
        } catch (_: Exception) {
            identityError = true
        }
    }

    val filePicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        selectedFile = uri?.lastPathSegment ?: if (uri != null) "تم اختيار الملف" else null
    }

    Surface(modifier = Modifier.fillMaxSize(), color = TornCanvas) {
        Column(
            modifier = Modifier
                .fillMaxSize()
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
                Text("إرسال ملف", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                Text(
                    selectedFile ?: "اختر صورة أو فيديو أو مستنداً أو أي ملف من هاتفك.",
                    color = TornMuted,
                    fontSize = 14.sp
                )
                Button(
                    onClick = { filePicker.launch(arrayOf("*/*")) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = TornBlue,
                        contentColor = TornInk
                    )
                ) {
                    Text("اختيار ملف", fontWeight = FontWeight.Bold)
                }
            }

            TornCard {
                Text("الانضمام إلى شبكة", color = TornBlueDark, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                OutlinedTextField(
                    value = joinCode,
                    onValueChange = { joinCode = it.take(64) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = { Text("رمز الدعوة") },
                    placeholder = { Text("سيُفعّل عند اكتمال نظام الشبكات") }
                )
                Button(
                    onClick = { },
                    enabled = false,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Text("الانضمام — قيد التطوير")
                }
            }

            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = TornPaleBlue,
                shape = RoundedCornerShape(15.dp)
            ) {
                Text(
                    text = "تم تجهيز هوية هذا الجهاز. الاتصال بين الأجهزة ونفق الشبكة لم يُفعّلا بعد.",
                    modifier = Modifier.padding(14.dp),
                    color = TornBlueDark,
                    fontSize = 13.sp
                )
            }
            Spacer(Modifier.weight(1f))
            Text(
                "شبكة خاصة مشفّرة • اتصال مباشر أولاً",
                color = TornMuted,
                fontSize = 12.sp
            )
        }
    }
}

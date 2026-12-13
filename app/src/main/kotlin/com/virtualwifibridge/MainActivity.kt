package com.virtualwifibridge

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.weight
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val Forest = Color(0xFF10251B)
private val Olive = Color(0xFF9CAF78)
private val Gold = Color(0xFFD8BC78)
private val Card = Color(0xFF1B3428)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(
                primary = Olive,
                secondary = Gold,
                background = Forest,
                surface = Card,
                onPrimary = Forest,
                onBackground = Color(0xFFF4F1E8),
                onSurface = Color(0xFFF4F1E8)
            )) {
                BridgeHome()
            }
        }
    }
}

@Composable
private fun BridgeHome() {
    var joinCode by remember { mutableStateOf("") }
    var selectedFile by remember { mutableStateOf<String?>(null) }
    val filePicker = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        selectedFile = uri?.lastPathSegment ?: if (uri != null) "تم اختيار الملف" else null
    }

    Surface(modifier = Modifier.fillMaxSize(), color = Forest) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 22.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(Modifier.height(12.dp))
            Text("VWB", color = Gold, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            Text(
                text = "Virtual Wi-Fi Bridge",
                color = Color(0xFFF4F1E8),
                fontSize = 26.sp,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = "انقل ملفاتك بين هاتفين، أينما كانا",
                color = Olive,
                fontSize = 15.sp
            )

            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = Card,
                shape = RoundedCornerShape(20.dp)
            ) {
                Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("إرسال ملف", color = Gold, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text(
                        selectedFile ?: "اختر صورة أو فيديو أو مستنداً أو ملفاً آخر من هاتفك.",
                        color = Color(0xFFE5E9E2)
                    )
                    Button(
                        onClick = { filePicker.launch(arrayOf("*/*")) },
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.buttonColors(containerColor = Olive, contentColor = Forest)
                    ) {
                        Text("اختيار ملف")
                    }
                }
            }

            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = Card,
                shape = RoundedCornerShape(20.dp)
            ) {
                Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("استقبال ملف", color = Gold, fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    OutlinedTextField(
                        value = joinCode,
                        onValueChange = { joinCode = it.take(64) },
                        modifier = Modifier.fillMaxWidth(),
                        singleLine = true,
                        label = { Text("رمز الاتصال") },
                        placeholder = { Text("أدخل الرمز الذي أرسله صديقك") }
                    )
                    Button(
                        onClick = { },
                        enabled = false,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("الاتصال — قيد التطوير")
                    }
                }
            }

            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = Color(0xFF29382B),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text(
                    text = "هذه نسخة تأسيسية للواجهة. لم يتم تفعيل النقل بعد؛ لن نعرض اتصالاً أو سرعة غير حقيقية.",
                    modifier = Modifier.padding(14.dp),
                    color = Color(0xFFE9DDBD),
                    fontSize = 13.sp
                )
            }
            Spacer(Modifier.weight(1f))
            Text("نقل مباشر أولاً • تشفير • استئناف النقل لاحقاً", color = Olive, fontSize = 12.sp)
        }
    }
}

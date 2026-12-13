package com.virtualwifibridge

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.wireguard.crypto.Key
import com.wireguard.crypto.KeyPair
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Creates a stable WireGuard device identity.
 *
 * The WireGuard private key is encrypted with an AES-GCM key held by Android Keystore.
 * Only the public key is intended to be shown or shared with other devices.
 */
data class StoredNetworkCredentials(
    val networkId: String,
    val token: String,
    val isOwner: Boolean,
    val inviteCode: String?,
    val requestId: String?
)

class DeviceIdentityStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    @Synchronized
    fun getOrCreatePublicKey(): String = loadOrCreateKeyPair().publicKey.toBase64()

    /**
     * Decrypts the device private key only for immediate in-memory tunnel setup.
     * Callers must never log, persist, display, or transmit this value.
     */
    @Synchronized
    fun readPrivateKeyBase64ForTunnel(): String =
        loadOrCreateKeyPair().privateKey.toBase64()

    private fun loadOrCreateKeyPair(): KeyPair {
        val savedIv = preferences.getString(KEY_IV, null)
        val savedCiphertext = preferences.getString(KEY_PRIVATE_KEY, null)
        return when {
            savedIv != null && savedCiphertext != null -> {
                val privateKeyBase64 = decryptPrivateKey(
                    Base64.decode(savedCiphertext, Base64.NO_WRAP),
                    Base64.decode(savedIv, Base64.NO_WRAP)
                )
                KeyPair(Key.fromBase64(privateKeyBase64))
            }
            savedIv == null && savedCiphertext == null ->
                KeyPair().also { storePrivateKey(it.privateKey.toBase64()) }
            else -> error("بيانات هوية الجهاز غير مكتملة؛ لم يتم إنشاء هوية بديلة تلقائياً.")
        }
    }

    private fun storePrivateKey(privateKeyBase64: String) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateWrappingKey())
        val encrypted = cipher.doFinal(privateKeyBase64.toByteArray(Charsets.UTF_8))

        preferences.edit()
            .putString(KEY_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .putString(KEY_PRIVATE_KEY, Base64.encodeToString(encrypted, Base64.NO_WRAP))
            .commit()
            .also { saved ->
                check(saved) { "تعذر حفظ هوية الجهاز محلياً." }
            }
    }

    private fun decryptPrivateKey(ciphertext: ByteArray, iv: ByteArray): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(
            Cipher.DECRYPT_MODE,
            getOrCreateWrappingKey(),
            GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv)
        )
        return cipher.doFinal(ciphertext).toString(Charsets.UTF_8)
    }

    private fun getOrCreateWrappingKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            ANDROID_KEYSTORE
        )
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return generator.generateKey()
    }


    fun saveNetworkCredentials(credentials: StoredNetworkCredentials) {
        val payload = JSONObject().apply {
            put("networkId", credentials.networkId)
            put("token", credentials.token)
            put("isOwner", credentials.isOwner)
            put("inviteCode", credentials.inviteCode)
            put("requestId", credentials.requestId)
        }.toString()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateWrappingKey())
        val encrypted = cipher.doFinal(payload.toByteArray(Charsets.UTF_8))
        check(
            preferences.edit()
                .putString(KEY_NETWORK_IV, Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .putString(KEY_NETWORK_DATA, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .commit()
        ) { "تعذر حفظ بيانات الشبكة بشكل آمن." }
    }

    fun loadNetworkCredentials(): StoredNetworkCredentials? {
        val ivText = preferences.getString(KEY_NETWORK_IV, null) ?: return null
        val dataText = preferences.getString(KEY_NETWORK_DATA, null) ?: return null
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(
            Cipher.DECRYPT_MODE,
            getOrCreateWrappingKey(),
            GCMParameterSpec(GCM_TAG_LENGTH_BITS, Base64.decode(ivText, Base64.NO_WRAP))
        )
        val payload = cipher.doFinal(Base64.decode(dataText, Base64.NO_WRAP))
            .toString(Charsets.UTF_8)
        val json = JSONObject(payload)
        return StoredNetworkCredentials(
            networkId = json.getString("networkId"),
            token = json.getString("token"),
            isOwner = json.getBoolean("isOwner"),
            inviteCode = json.optString("inviteCode").takeIf { it.isNotBlank() },
            requestId = json.optString("requestId").takeIf { it.isNotBlank() }
        )
    }

    fun clearNetworkCredentials() {
        preferences.edit()
            .remove(KEY_NETWORK_IV)
            .remove(KEY_NETWORK_DATA)
            .apply()
    }

    private companion object {
        const val PREFS_NAME = "vwb_device_identity"
        const val KEY_IV = "private_key_iv"
        const val KEY_PRIVATE_KEY = "encrypted_private_key"
        const val KEY_NETWORK_IV = "network_credentials_iv"
        const val KEY_NETWORK_DATA = "network_credentials_encrypted"
        const val KEY_ALIAS = "vwb_device_identity_aes_key"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val GCM_TAG_LENGTH_BITS = 128
    }
}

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

/**
 * Creates a stable WireGuard device identity.
 *
 * The WireGuard private key is encrypted with an AES-GCM key held by Android Keystore.
 * Only the public key is intended to be shown or shared with other devices.
 */
class DeviceIdentityStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    @Synchronized
    fun getOrCreatePublicKey(): String {
        val savedIv = preferences.getString(KEY_IV, null)
        val savedCiphertext = preferences.getString(KEY_PRIVATE_KEY, null)

        val keyPair = when {
            savedIv != null && savedCiphertext != null -> {
                val privateKeyBase64 = decryptPrivateKey(
                    Base64.decode(savedCiphertext, Base64.NO_WRAP),
                    Base64.decode(savedIv, Base64.NO_WRAP)
                )
                KeyPair(Key.fromBase64(privateKeyBase64))
            }
            savedIv == null && savedCiphertext == null -> {
                KeyPair().also { storePrivateKey(it.privateKey.toBase64()) }
            }
            else -> error("بيانات هوية الجهاز غير مكتملة؛ لم يتم إنشاء هوية بديلة تلقائياً.")
        }

        return keyPair.publicKey.toBase64()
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

    private companion object {
        const val PREFS_NAME = "vwb_device_identity"
        const val KEY_IV = "private_key_iv"
        const val KEY_PRIVATE_KEY = "encrypted_private_key"
        const val KEY_ALIAS = "vwb_device_identity_aes_key"
        const val ANDROID_KEYSTORE = "AndroidKeyStore"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val GCM_TAG_LENGTH_BITS = 128
    }
}

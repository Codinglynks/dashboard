package app.panel.dashboard.push

import java.math.BigInteger
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.SecureRandom
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Clés de cet appareil, en base64url. La clé privée ne quitte jamais le téléphone. */
data class PushKeys(val privateKey: String, val p256dh: String, val auth: String)

/**
 * Déchiffre les notifications, chiffrées par l'API comme pour un navigateur (RFC 8291 et 8188, apps/api/src/lib/
 * webpush.ts). Google achemine le message sans pouvoir le lire.
 */
object PushCrypto {
    private const val SALT_LENGTH = 16
    private const val POINT_LENGTH = 65
    private const val HEADER_LENGTH = SALT_LENGTH + 4 + 1 + POINT_LENGTH
    private const val TAG_BITS = 128
    private const val LAST_RECORD: Byte = 2

    fun generate(): PushKeys {
        val pair = KeyPairGenerator.getInstance("EC").run {
            initialize(ECGenParameterSpec("secp256r1"))
            generateKeyPair()
        }
        val point = (pair.public as ECPublicKey).w
        return PushKeys(
            privateKey = encode(pair.private.encoded),
            p256dh = encode(byteArrayOf(4) + fixed(point.affineX) + fixed(point.affineY)),
            auth = encode(ByteArray(16).also { SecureRandom().nextBytes(it) }),
        )
    }

    /** Lève [GeneralSecurityException] ou [IllegalArgumentException] si le message n'est pas pour cet appareil. */
    fun decrypt(message: String, keys: PushKeys): String {
        val body = decode(message)
        require(body.size > HEADER_LENGTH && body[SALT_LENGTH + 4].toInt() == POINT_LENGTH) { "Message illisible" }
        val salt = body.copyOfRange(0, SALT_LENGTH)
        val sender = body.copyOfRange(HEADER_LENGTH - POINT_LENGTH, HEADER_LENGTH)
        val factory = KeyFactory.getInstance("EC")
        val privateKey = factory.generatePrivate(PKCS8EncodedKeySpec(decode(keys.privateKey))) as ECPrivateKey
        val point = ECPoint(BigInteger(1, sender.copyOfRange(1, 33)), BigInteger(1, sender.copyOfRange(33, POINT_LENGTH)))
        val shared = KeyAgreement.getInstance("ECDH").run {
            init(privateKey)
            doPhase(factory.generatePublic(ECPublicKeySpec(point, privateKey.params)), true)
            generateSecret()
        }
        val secret = hkdf(decode(keys.auth), shared, info("WebPush: info") + decode(keys.p256dh) + sender, 32)
        val contentKey = hkdf(salt, secret, info("Content-Encoding: aes128gcm"), 16)
        val nonce = hkdf(salt, secret, info("Content-Encoding: nonce"), 12)
        val plain = Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.DECRYPT_MODE, SecretKeySpec(contentKey, "AES"), GCMParameterSpec(TAG_BITS, nonce))
            doFinal(body, HEADER_LENGTH, body.size - HEADER_LENGTH)
        }
        val end = plain.indexOfLast { it != 0.toByte() }
        require(end >= 0 && plain[end] == LAST_RECORD) { "Message incomplet" }
        return String(plain, 0, end, Charsets.UTF_8)
    }

    /** HKDF-SHA-256 (RFC 5869), limité à un bloc : 32 octets suffisent ici. */
    private fun hkdf(salt: ByteArray, input: ByteArray, info: ByteArray, length: Int): ByteArray =
        hmac(hmac(salt, input), info + 1).copyOf(length)

    private fun hmac(key: ByteArray, data: ByteArray): ByteArray = Mac.getInstance("HmacSHA256").run {
        init(SecretKeySpec(key, "HmacSHA256"))
        doFinal(data)
    }

    private fun info(name: String) = name.toByteArray() + 0

    /** Coordonnée sur 32 octets, sans l'octet de signe de BigInteger. */
    private fun fixed(value: BigInteger): ByteArray {
        val bytes = value.toByteArray()
        return ByteArray(32).also { out ->
            val length = minOf(bytes.size, 32)
            bytes.copyInto(out, 32 - length, bytes.size - length)
        }
    }

    private fun encode(bytes: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    private fun decode(text: String): ByteArray = Base64.getUrlDecoder().decode(text)
}

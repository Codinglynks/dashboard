package app.panel.dashboard.push

import java.math.BigInteger
import java.security.AlgorithmParameters
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.spec.ECPrivateKeySpec
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class PushCryptoTest {
    /** Exemple de la RFC 8291 (annexe A), aussi vérifié côté API (apps/api/test/push.test.ts). */
    private val message = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8w" +
        "EqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    private val keys = PushKeys(
        privateKey = pkcs8("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"),
        p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth = "BTBZMqHH6r4Tts7J_aSIgg",
    )

    private fun pkcs8(scalar: String): String {
        val curve = AlgorithmParameters.getInstance("EC").run {
            init(ECGenParameterSpec("secp256r1"))
            getParameterSpec(ECParameterSpec::class.java)
        }
        val value = BigInteger(1, Base64.getUrlDecoder().decode(scalar))
        val key = KeyFactory.getInstance("EC").generatePrivate(ECPrivateKeySpec(value, curve))
        return Base64.getUrlEncoder().withoutPadding().encodeToString(key.encoded)
    }

    @Test
    fun `déchiffre l'exemple de la RFC 8291`() {
        assertEquals("When I grow up, I want to be a watermelon", PushCrypto.decrypt(message, keys))
    }

    @Test
    fun `refuse un message modifié, tronqué ou destiné à un autre appareil`() {
        val altered = message.dropLast(3) + "AAA"
        assertThrows(GeneralSecurityException::class.java) { PushCrypto.decrypt(altered, keys) }
        assertThrows(GeneralSecurityException::class.java) { PushCrypto.decrypt(message, PushCrypto.generate()) }
        for (text in listOf("", "AAAA", "pas du base64", message.take(100))) {
            assertThrows(IllegalArgumentException::class.java) { PushCrypto.decrypt(text, keys) }
        }
    }

    @Test
    fun `crée des clés au format attendu par l'API`() {
        val generated = List(50) { PushCrypto.generate() }
        for (key in generated) {
            assertEquals(87, key.p256dh.length)
            assertEquals(22, key.auth.length)
            assertEquals(4, Base64.getUrlDecoder().decode(key.p256dh)[0].toInt())
        }
        assertNotEquals(generated[0], generated[1])
    }

    @Test
    fun `lit le contenu d'une alerte`() {
        val json = """{"title":"Nouvelle note","body":"SVT","url":"/app/-/grades","tag":"x"}"""
        assertEquals(PushMessage("Nouvelle note", "SVT", "/app/-/grades", "x"), PushMessage.parse(json))
        assertEquals(PushMessage("Panel", "", "/", null), PushMessage.parse("""{"title":"Panel"}"""))
        for (text in listOf("", "null", "{}", """{"title":" "}""")) assertNull(PushMessage.parse(text))
    }
}

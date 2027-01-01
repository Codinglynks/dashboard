package app.panel.dashboard.data.api

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.ProviderException
import java.security.spec.ECGenParameterSpec
import java.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * Prouve à l'API que la requête vient de l'application publiée, sur un téléphone non modifié : la puce certifie une clé neuve,
 * avec le défi de l'API, le nom et la signature de l'application. La clé ne sert à rien d'autre et est aussitôt supprimée.
 */
class AppAttestation {
    private val mutex = Mutex()

    /** Certificats en base64, séparés par des virgules ; null si le téléphone ne sait pas les fournir. */
    suspend fun certify(challenge: String): String? = withContext(Dispatchers.IO) {
        mutex.withLock {
            try {
                certificates(challenge.toByteArray())
            } catch (_: GeneralSecurityException) {
                null
            } catch (_: ProviderException) {
                null
            } catch (_: IOException) {
                null
            }
        }
    }

    private fun certificates(challenge: ByteArray): String? {
        val store = KeyStore.getInstance(STORE).apply { load(null) }
        try {
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE).run {
                initialize(
                    KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                        .setDigests(KeyProperties.DIGEST_SHA256)
                        .setAttestationChallenge(challenge)
                        .build(),
                )
                generateKeyPair()
            }
            return store.getCertificateChain(ALIAS)
                ?.joinToString(",") { Base64.getEncoder().encodeToString(it.encoded) }
        } finally {
            store.deleteEntry(ALIAS)
        }
    }

    private companion object {
        const val STORE = "AndroidKeyStore"
        const val ALIAS = "panel-attestation"
    }
}

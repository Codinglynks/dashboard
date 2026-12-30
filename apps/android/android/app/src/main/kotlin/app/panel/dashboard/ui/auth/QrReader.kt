package app.panel.dashboard.ui.auth

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import androidx.core.graphics.createBitmap
import app.panel.dashboard.data.api.ApiException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** Côté visé pour lire une image : une grande photo se lit mieux réduite. */
private const val SIDE = 1200

/**
 * Appareil photo, dans la fenêtre des services Google Play : l'application n'a pas à demander l'autorisation. `null` si la
 * fenêtre est refermée.
 */
suspend fun scanQr(context: Context): String? = suspendCancellableCoroutine { waiting ->
    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
    GmsBarcodeScanning.getClient(context, options).startScan()
        .addOnSuccessListener { waiting.resume(it.rawValue) }
        .addOnCanceledListener { waiting.resume(null) }
        .addOnFailureListener {
            waiting.resumeWithException(
                ApiException(0, "qr_scanner", "L’appareil photo n’est pas disponible. Faites une capture d’écran du QR code, puis choisissez-la."),
            )
        }
}

/** QR code d'une capture d'écran ou d'une photo, lu sur le téléphone. */
suspend fun readQr(context: Context, uri: Uri): String = withContext(Dispatchers.IO) {
    val bytes = try {
        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
    } catch (_: IOException) {
        null
    }
    bytes?.let(::decodeQr) ?: throw ApiException(0, "qr_unreadable", "Aucun QR code lisible dans cette image : cadrez-le de plus près.")
}

fun decodeQr(image: ByteArray): String? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(image, 0, image.size, bounds)
    val sample = maxOf(1, maxOf(bounds.outWidth, bounds.outHeight) / SIDE)
    // Plus réduite, puis moins : selon l'image, l'une ou l'autre se lit.
    return listOf(sample, sample * 2, maxOf(1, sample / 2)).distinct().firstNotNullOfOrNull { size ->
        BitmapFactory.decodeByteArray(image, 0, image.size, BitmapFactory.Options().apply { inSampleSize = size })?.let(::decode)
    }
}

private fun decode(source: Bitmap): String? {
    // Fond blanc : une capture peut être transparente.
    val bitmap = createBitmap(source.width, source.height)
    Canvas(bitmap).run {
        drawColor(Color.WHITE)
        drawBitmap(source, 0f, 0f, null)
    }
    val pixels = IntArray(bitmap.width * bitmap.height)
    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    val light = RGBLuminanceSource(bitmap.width, bitmap.height, pixels)
    return listOf(light, light.invert()).firstNotNullOfOrNull {
        try {
            QRCodeReader().decode(BinaryBitmap(HybridBinarizer(it)), mapOf(DecodeHintType.TRY_HARDER to true)).text
        } catch (_: ReaderException) {
            null
        }
    }
}

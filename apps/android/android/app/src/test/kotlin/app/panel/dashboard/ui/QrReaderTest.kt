package app.panel.dashboard.ui

import android.app.Application
import app.panel.dashboard.ui.auth.decodeQr
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class QrReaderTest {
    private fun resource(name: String) = javaClass.getResourceAsStream("/$name")!!.readBytes()

    @Test
    fun `lit le QR code de Pronote dans une image`() {
        assertTrue(decodeQr(resource("pronote-qr.png"))!!.contains("/pronote/mobile.eleve.html"))
    }

    @Test
    fun `rend null sans image lisible`() {
        assertNull(decodeQr(ByteArray(10)))
    }
}

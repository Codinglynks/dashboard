package app.panel.dashboard

import android.net.Uri
import android.webkit.WebResourceRequest
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class InlineRequestTest {
    @Test
    fun `laisse passer la page du mail et ses images intégrées`() {
        assertTrue(request("data:text/html;charset=utf-8;base64,").isInline)
        assertTrue(request("data:image/png;base64,AAAA").isInline)
    }

    @Test
    fun `ne laisse passer aucune adresse du réseau ou de l'appareil`() {
        for (url in listOf("https://exemple.fr/data:image/png", "http://exemple.fr/", "file:///data/a", "content://data/a")) {
            assertFalse(url, request(url).isInline)
        }
    }

    private fun request(address: String) = object : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(address)
        override fun isForMainFrame() = true
        override fun isRedirect() = false
        override fun hasGesture() = false
        override fun getMethod() = "GET"
        override fun getRequestHeaders() = emptyMap<String, String>()
    }
}

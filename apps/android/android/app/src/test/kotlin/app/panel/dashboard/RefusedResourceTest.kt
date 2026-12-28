package app.panel.dashboard

import android.app.Application
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], application = Application::class)
class RefusedResourceTest {
    /** Android lève une exception si le motif de la réponse contient un accent. */
    @Test
    fun `refuse une ressource sans erreur`() {
        val response = refusedResource()
        assertEquals(403, response.statusCode)
        assertEquals(0, response.data.available())
    }
}

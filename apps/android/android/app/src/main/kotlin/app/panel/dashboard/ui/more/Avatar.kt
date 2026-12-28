package app.panel.dashboard.ui.more

import android.graphics.BitmapFactory
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.panel.dashboard.domain.initials
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.rememberLoader

/** Photo de profil déposée sur Panel, sinon les initiales. */
@Composable
fun Avatar(modifier: Modifier = Modifier, size: Dp = 56.dp) {
    val user = LocalUser.current
    val api = LocalContainer.current.api
    val photo = user.avatarVersion?.let { version ->
        rememberLoader("avatar", user.id, version) {
            val bytes = api.bytes("/api/account/avatar?v=$version")
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
        }.data
    }
    Box(
        modifier.size(size).clip(MaterialShapes.Cookie9Sided.toShape()).background(MaterialTheme.colorScheme.primary)
            .clearAndSetSemantics { },
        Alignment.Center,
    ) {
        Crossfade(photo, label = "photo") { shown ->
            Box(Modifier.fillMaxSize(), Alignment.Center) {
                if (shown == null) {
                    Text(
                        initials(user.displayName).ifEmpty { user.displayName.take(1).uppercase() },
                        color = MaterialTheme.colorScheme.onPrimary,
                        style = if (size < 48.dp) MaterialTheme.typography.titleSmallEmphasized else MaterialTheme.typography.titleLargeEmphasized,
                    )
                } else {
                    Image(shown, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
                }
            }
        }
    }
}

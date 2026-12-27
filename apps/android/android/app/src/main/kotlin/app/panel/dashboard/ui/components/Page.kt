package app.panel.dashboard.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MediumFlexibleTopAppBar
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.pulltorefresh.PullToRefreshDefaults
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTopAppBarState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.ui.theme.page

/** Largeur au-delà de laquelle une colonne de texte ou de formulaire devient pénible à lire. */
val ReadableWidth = 840.dp
val PagePadding = 16.dp

/**
 * Page de l'application : grand titre qui se réduit au défilement, retour, actions, et « tirer pour actualiser » si
 * [onRefresh] est donné.
 */
@Composable
fun Page(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    onBack: (() -> Unit)? = null,
    large: Boolean = false,
    /** Faux : contenu placé dans le volet d'une autre page. */
    showBar: Boolean = true,
    actions: @Composable RowScope.() -> Unit = {},
    floatingAction: @Composable () -> Unit = {},
    refreshing: Boolean = false,
    onRefresh: (() -> Unit)? = null,
    header: @Composable ColumnScope.() -> Unit = {},
    content: @Composable (PaddingValues) -> Unit,
) {
    val state = rememberTopAppBarState()
    val behavior = if (large) {
        TopAppBarDefaults.exitUntilCollapsedScrollBehavior(state)
    } else {
        TopAppBarDefaults.pinnedScrollBehavior(state)
    }
    val background = if (showBar) MaterialTheme.colorScheme.page else Color.Transparent
    val colors = TopAppBarDefaults.topAppBarColors(containerColor = background, scrolledContainerColor = background)
    val back: @Composable () -> Unit = { if (onBack != null) BackButton(onBack) }
    Scaffold(
        modifier = modifier.nestedScroll(behavior.nestedScrollConnection),
        containerColor = background,
        contentWindowInsets = WindowInsets.safeDrawing,
        floatingActionButton = floatingAction,
        topBar = {
            // Fond sous les onglets et filtres de `header`, qui restent en place pendant le défilement.
            if (showBar) Column(Modifier.background(background)) {
                if (large) {
                    MediumFlexibleTopAppBar(
                        title = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        subtitle = subtitle?.let { { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
                        navigationIcon = back,
                        actions = actions,
                        colors = colors,
                        scrollBehavior = behavior,
                    )
                } else {
                    TopAppBar(
                        title = {
                            Column {
                                Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                if (subtitle != null) {
                                    Text(
                                        subtitle,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        },
                        navigationIcon = back,
                        actions = actions,
                        colors = colors,
                        scrollBehavior = behavior,
                    )
                }
                header()
            }
        },
    ) { padding ->
        if (onRefresh == null) {
            content(padding)
        } else {
            val pull = rememberPullToRefreshState()
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = onRefresh,
                state = pull,
                indicator = {
                    PullToRefreshDefaults.LoadingIndicator(
                        state = pull,
                        isRefreshing = refreshing,
                        modifier = Modifier.align(Alignment.TopCenter).padding(top = padding.calculateTopPadding()),
                    )
                },
            ) { content(padding) }
        }
    }
}

@Composable
fun BackButton(onBack: () -> Unit) = FilledTonalIconButton(onBack, Modifier.padding(horizontal = 8.dp)) {
    PanelIcon(R.drawable.ic_arrow_back, "Retour")
}

/** Contenu défilant d'une page, centré sur grand écran. */
@Composable
fun PageColumn(
    padding: PaddingValues,
    modifier: Modifier = Modifier,
    spacing: Dp = 8.dp,
    maxWidth: Dp = ReadableWidth,
    content: @Composable ColumnScope.() -> Unit,
) = Box(Modifier.fillMaxSize().imePadding(), Alignment.TopCenter) {
    Column(
        modifier
            .widthIn(max = maxWidth)
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(padding)
            .padding(horizontal = PagePadding)
            .padding(bottom = 24.dp),
        Arrangement.spacedBy(spacing),
        content = content,
    )
}

/** Feuille du bas, à la place d'une fenêtre. */
@Composable
fun PanelSheet(
    onClose: () -> Unit,
    title: String? = null,
    subtitle: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) = ModalBottomSheet(
    onDismissRequest = onClose,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    contentWindowInsets = { WindowInsets.safeDrawing.only(WindowInsetsSides.Top) },
) {
    Column(
        Modifier
            .fillMaxWidth()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp)
            .windowInsetsPadding(WindowInsets.navigationBars)
            .padding(bottom = 24.dp),
        Arrangement.spacedBy(12.dp),
    ) {
        if (title != null) {
            Column {
                Text(title, style = MaterialTheme.typography.headlineSmallEmphasized)
                if (subtitle != null) {
                    Text(
                        subtitle,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
        content()
    }
}

package app.panel.dashboard.ui.auth

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.AnnotatedString
import app.panel.dashboard.data.model.AccountInfo
import app.panel.dashboard.data.model.Ok
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LoaderContent
import app.panel.dashboard.ui.components.LocalContainer
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.rememberAction
import app.panel.dashboard.ui.components.rememberLoader
import app.panel.dashboard.ui.components.rememberQuickAction

/* Étapes imposées par l'API avant d'ouvrir l'application. */

@Composable
fun PrivacyGate() {
    val container = LocalContainer.current
    val config = rememberLoader("auth-config") { container.session.config() }
    val action = rememberAction()
    val quick = rememberQuickAction()
    var accepted by remember { mutableStateOf(false) }
    AuthLayout(
        "Politique de confidentialité",
        "La politique de confidentialité de Panel a été mise à jour. Elle explique quelles données sont traitées et comment " +
            "les contrôler. Vous devez l’accepter pour accéder à votre compte.",
        footer = { LogoutButton { quick { container.session.logout() } } },
    ) {
        PrivacyCheck(accepted) { accepted = it }
        FormError(action.error)
        SubmitButton(
            "Continuer",
            {
                action.run {
                    container.api.post<Ok>("/api/account/privacy/accept")
                    container.session.updateUser { it.copy(privacyAccepted = true) }
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
            accepted,
        )
        config.data?.contactEmail?.let {
            FinePrint(AnnotatedString("Une question ? Contactez l’administrateur : $it"))
        }
    }
}

/** Administrateur sans double authentification ; sans mot de passe Panel, il en crée d'abord un. */
@Composable
fun TotpGate() {
    val container = LocalContainer.current
    val quick = rememberQuickAction()
    val account = rememberLoader("account-totp") { container.api.get<AccountInfo>("/api/account") }
    AuthLayout(
        "Double authentification",
        "Un compte administrateur doit être protégé par un code temporaire (TOTP).",
        footer = { LogoutButton { quick { container.session.logout() } } },
    ) {
        LoaderContent(account) { info ->
            if (info.hasPassword) {
                TotpPanel(info, isAdmin = true) { quick { container.session.refresh() } }
            } else {
                Text(
                    "Créez d’abord un mot de passe Panel : la double authentification y est rattachée. Vos autres méthodes de " +
                        "connexion ne changent pas.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                PasswordForm(info, account::reload)
            }
        }
    }
}

import TextInput from "../generic/UserInputs/TextInput";
import Button from "../generic/UserInputs/Button";

import AccountIcon from "../graphics/AccountIcon"
import KeyIcon from "../graphics/KeyIcon"

import "./LoginForm.css";

// Repris d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish), src/components/Login/LoginForm.jsx.
// Panel : formulaire de présentation seulement (mêmes champs, classes et états du bouton qu'EDP). La connexion
// est faite par Panel (cookie de session) : plus de « rester connecté », de stockage local des identifiants,
// ni de chiffrement crypto-js ; les identifiants ne sont jamais conservés dans le navigateur.
export const submitButtonAvailableStates = {
    "Connexion...": "submitting",
    "Connecté": "submitted",
    "Échec de la connexion": "invalid",
    "Invalide": "invalid"
}

export default function LoginForm({
    username,
    password,
    onUsernameChange,
    onPasswordChange,
    onSubmit,
    submitButtonText = "Se connecter",
    errorMessage = "",
    usernamePlaceholder = "Identifiant",
    passwordPlaceholder = "Mot de passe",
    passwordForgottenLink = null,
    children = null,
    ...props
}) {
    const handleSubmit = (event) => {
        event.preventDefault();
        if (submitButtonText === "Connecté" || submitButtonText === "Connexion...") {
            return;
        }
        onSubmit();
    }

    return (
        <form onSubmit={handleSubmit} {...props} id={props.id ?? "login-form"}>
            <TextInput className="login-input" textType="text" placeholder={usernamePlaceholder} autoComplete="username" value={username} icon={<AccountIcon />} onChange={(event) => onUsernameChange(event.target.value)} isRequired={true} warningMessage="Veuillez entrer votre identifiant" />
            <TextInput className="login-input" textType="password" placeholder={passwordPlaceholder} autoComplete="current-password" value={password} icon={<KeyIcon />} onChange={(event) => onPasswordChange(event.target.value)} isRequired={true} warningMessage="Veuillez entrer votre mot de passe" />
            <p className="error-message" role={errorMessage ? "alert" : undefined}>{errorMessage}</p>
            {(children || passwordForgottenLink) && <div className="login-option">
                {children}
                {passwordForgottenLink}
            </div>}
            <Button id="submit-login" state={submitButtonText && submitButtonAvailableStates[submitButtonText]} buttonType="submit" value={submitButtonText} />
        </form>
    )
}

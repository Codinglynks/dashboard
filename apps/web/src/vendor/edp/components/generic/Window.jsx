// Remplace components/generic/Window.jsx d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish).
// Le gestionnaire de fenêtres d'EDP (glisser-déposer, redimensionnement, préférences de disposition)
// dépend du contexte utilisateur d'EDP : il n'est pas repris. On garde les mêmes classes CSS et les
// mêmes noms de composants, avec une mise en page statique.
import { useContext } from "react";
import { AppContext } from "../../App";

import "./Window.css";

export function WindowsContainer({ children, name = "", className = "", id = "", ...props }) {
    const { isTabletLayout } = useContext(AppContext) ?? {};
    return (
        <div className={`windows-container ${className}`} data-name={(isTabletLayout ? "tablet-" : "") + name} id={id} {...props}>
            {children}
        </div>
    );
}

export function WindowsLayout({ children, direction = "row", growthFactor = 1, ultimateContainer = false, className = "", ...props }) {
    const { isTabletLayout } = useContext(AppContext) ?? {};

    // Sur tablette/mobile, les colonnes sont empilées par la page (comportement d'EDP).
    if (isTabletLayout && !ultimateContainer) {
        return children;
    }
    return (
        <div className={`windows-layout ${direction === "row" ? "d-row" : "d-column"} ${className}`} style={{ flexGrow: growthFactor }} {...props}>
            {children}
        </div>
    );
}

export function MoveableContainer({ children, className = "", ...props }) {
    return (
        <div className={`moveable-container ${className}`} {...props}>
            {children}
        </div>
    );
}

export function Window({ children, growthFactor = 1, WIP = false, className = "", ...props }) {
    return (
        <section className={`window ${className} ${WIP ? "work-in-progress" : ""}`} style={{ flexGrow: growthFactor }} {...props}>
            {WIP ? <p className="wip-info">Fonctionnalité en cours de développement…</p> : children}
        </section>
    );
}

export function WindowHeader({ children, className = "", ...props }) {
    return (
        <div className={`window-header ${className}`} {...props}>
            {children}
        </div>
    );
}

export function WindowContent({ children, className = "", ...props }) {
    return (
        <div className={`window-content ${className}`} {...props}>
            {children}
        </div>
    );
}

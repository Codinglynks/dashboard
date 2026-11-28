
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import EmptyStateIllustration from "../graphics/EmptyStateIllustration";
import PanelLogoFullWidth from "../graphics/PanelLogoFullWidth";

import "./Error404.css";

export default function Error404() {
    function getRandomInt(min, max) {
        return Math.floor(min + Math.random() * (max - min));
    }

    const location = useLocation()

    console.log("Erreur 404:", location)

    return (
        <div id="error-404">
            <PanelLogoFullWidth />
            <div id="error-404-container">
                <EmptyStateIllustration className="confused-illustration" />
                <h1>
                    Erreur 404 :
                </h1>
                <p className="funny-explanation">
                    Cette page n'existe pas ou a été déplacée.
                </p>
                <Link to="/" className="button">Retourner à l'accueil</Link>
            </div>
        </div>
    )
}
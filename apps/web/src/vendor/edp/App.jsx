// Remplace src/App.jsx d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish).
// Seul le contexte `AppContext` est conservé ici : son contenu (données, réglages, fonctions de chargement)
// est fourni par Panel dans apps/web/src/edp/EdpProvider.tsx, à partir de notre API (/api/*).
// Les fonctions de tri des réponses d'École Directe sont dans ./sorters.js et ./gradesStore.js.
import { createContext } from "react";

import "./App.css";

export const AppContext = createContext(null);

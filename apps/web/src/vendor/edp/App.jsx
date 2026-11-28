// Remplace src/App.jsx d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish) : seul le contexte
// est conservé, fourni par apps/web/src/edp/EdpProvider.tsx avec les données de notre API.
import { createContext } from "react";

export const AppContext = createContext(null);

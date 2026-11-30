// Panel : retire (ou remet) une matière du calcul des moyennes, à côté du « + » de simulation.
import { useContext } from "react";

import EyeVisible from "../../graphics/EyeVisible";
import EyeHidden from "../../graphics/EyeHidden";

import { AppContext } from "../../../App";

export default function SubjectExclusionTrigger({ subjectKey, selectedPeriod, excluded = false }) {
    const { toggleSubjectExcluded } = useContext(AppContext);
    if (!toggleSubjectExcluded) return null;
    const toggle = () => toggleSubjectExcluded(subjectKey, selectedPeriod);
    return (
        <span className="grade-simulation-trigger subject-exclusion-trigger" role="button" tabIndex={0} aria-pressed={excluded} aria-label={excluded ? "Remettre la matière dans le calcul des moyennes" : "Retirer la matière du calcul des moyennes"} onClick={toggle} onKeyDown={(event) => event.key === "Enter" && toggle()}>
            {excluded ? <EyeHidden /> : <EyeVisible />}
        </span>
    )
}

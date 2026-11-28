import { useState, useContext } from "react";
import { AppContext } from "../../../App";
import Interrogation from "./Interrogation";
import EmptyStateIllustration from "../../graphics/EmptyStateIllustration";

import "./UpcomingAssignments.css";
const placeholder = [
    <span>Aucun contrôle de prévu prochainement.</span>,
    <span>C'est calme...<br />Aucun contrôle à venir.</span>,
    <span>Les contrôles se font discrets, profitez-en pour prendre de l'avance.</span>,
]

export default function UpcomingAssignments() {
    const { useUserData } = useContext(AppContext)
    const upcomingAssignments = useUserData("upcomingAssignments");
    const currentUpcomingAssignments = upcomingAssignments.get();
    const [choosenPlaceholder, _] = useState(placeholder[parseInt(Math.random() * placeholder.length)])

    return currentUpcomingAssignments?.length
        ? currentUpcomingAssignments.map((e) => <Interrogation task={e} key={e.id} />)
        : <div className="loading">
            {choosenPlaceholder}
            <EmptyStateIllustration />
        </div>
}
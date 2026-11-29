// Panel : une évaluation de compétence s'affiche en pastilles colorées (une par compétence, couleur du
// niveau), à la place du libellé « Comp » d'EDP. Écart volontaire, voir docs/edp-native-progress.md.
// Les couleurs reprennent l'échelle de la vue Compétences (Information.jsx), en dur comme là-bas.
// « Non évaluée » est gris.

const SKILL_COLORS = {
    light: { "Non atteint": "#F00", "Partiellement atteint": "#DA8700", "Atteint": "#0070C0", "Dépassé": "#03a880" },
    dark: { "Non atteint": "#FF0000", "Partiellement atteint": "#FFC000", "Atteint": "#0070C0", "Dépassé": "#00B050" },
};
const NOT_EVALUATED_COLOR = { light: "#0008", dark: "#FFF8" };

export function skillColor(level, theme) {
    const mode = theme === "dark" ? "dark" : "light";
    return SKILL_COLORS[mode][level] ?? NOT_EVALUATED_COLOR[mode];
}

/** `skills` : [{ id, name, value }] où `value` est le libellé du niveau (formatSkills de gradesTools). */
export default function SkillDots({ skills = [], theme }) {
    const items = skills.length > 0 ? skills : [{ id: "none", name: "Compétences non évaluées", value: "Non évaluée" }];
    return (
        <span className="skill-dots">
            {items.map((skill, i) => (
                <span
                    key={`${skill.id}-${i}`}
                    role="img"
                    className="skill-dot"
                    title={`${skill.name} : ${skill.value}`}
                    aria-label={`${skill.name} : ${skill.value}`}
                    style={{ backgroundColor: skillColor(skill.value, theme) }}
                />
            ))}
        </span>
    );
}

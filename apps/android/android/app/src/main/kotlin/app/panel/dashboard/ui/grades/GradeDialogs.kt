package app.panel.dashboard.ui.grades

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.data.model.GradeGoal
import app.panel.dashboard.domain.GoalPlan
import app.panel.dashboard.domain.GoalResult
import app.panel.dashboard.domain.Period
import app.panel.dashboard.domain.SimulatedGrade
import app.panel.dashboard.domain.Subject
import app.panel.dashboard.domain.fmtGrade
import app.panel.dashboard.domain.planGoal
import app.panel.dashboard.domain.subjectTitle
import app.panel.dashboard.domain.suggestedTarget
import app.panel.dashboard.ui.components.FormError
import app.panel.dashboard.ui.components.LocalUser
import app.panel.dashboard.ui.components.Notice
import app.panel.dashboard.ui.components.PanelField
import app.panel.dashboard.ui.components.PanelSheet
import app.panel.dashboard.ui.components.SecondaryButton
import app.panel.dashboard.ui.components.Stepper
import app.panel.dashboard.ui.components.SubmitButton
import app.panel.dashboard.ui.components.SwitchItem
import app.panel.dashboard.ui.components.Tone
import app.panel.dashboard.ui.components.rememberAction
import java.util.UUID

private const val MAX_TESTS = 20

private fun number(text: String) = text.replace(',', '.').toDoubleOrNull()

@Composable
private fun NumberField(label: String, value: String, onChange: (String) -> Unit, modifier: Modifier, last: Boolean = false, suffix: String? = null) =
    PanelField(
        label,
        value,
        { text -> if (text.length <= 6 && text.all { it.isDigit() || it == ',' || it == '.' }) onChange(text) },
        modifier,
        keyboard = KeyboardType.Decimal,
        ime = if (last) ImeAction.Done else ImeAction.Next,
        suffix = suffix,
    )

/** Note ajoutée pour voir son effet sur les moyennes ; elle reste sur cet écran. */
@Composable
fun SimulationSheet(period: Period, subject: Subject, onAdd: (SimulatedGrade) -> Unit, onClose: () -> Unit) {
    var value by rememberSaveable { mutableStateOf("10") }
    var scale by rememberSaveable { mutableStateOf("20") }
    var coef by rememberSaveable { mutableStateOf("1") }
    val grade = number(value)
    val outOf = number(scale)
    val weight = number(coef)
    val valid = grade != null && outOf != null && weight != null && outOf in 1.0..1000.0 && grade <= outOf && weight in 0.1..100.0
    PanelSheet(onClose, "Simuler une note", subjectTitle(subject.name)) {
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
            NumberField("Note", value, { value = it }, Modifier.weight(1f))
            NumberField("Sur", scale, { scale = it }, Modifier.weight(1f))
        }
        NumberField("Coefficient", coef, { coef = it }, Modifier.fillMaxWidth(), last = true)
        Text(
            "Cette note disparaîtra en quittant la page.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        SubmitButton(
            "Ajouter",
            {
                onAdd(SimulatedGrade(UUID.randomUUID().toString(), period.key, subject.key, "Note simulée", grade!!, outOf!!, weight!!))
                onClose()
            },
            Modifier.fillMaxWidth(),
            enabled = valid,
        )
    }
}

private fun inTests(tests: Int) = if (tests == 1) "en un seul contrôle" else "en $tests contrôles"

/** Objectif sous les notes d'une matière. */
fun goalLabel(goal: GradeGoal, plan: GoalPlan): String {
    val target = fmtGrade(goal.target)
    return when (val result = plan.result) {
        is GoalResult.Needed ->
            "Objectif $target : ${fmtGrade(result.value)}" + (if (goal.coef != 1.0) " (coef. ${fmtGrade(goal.coef)})" else "") +
                " minimum" + if (plan.tests > 1) " sur ${plan.tests} contrôles" else ""
        GoalResult.Reached -> "Objectif $target atteint"
        GoalResult.Impossible -> "Objectif $target : impossible ${inTests(plan.tests)}"
        GoalResult.Unknown -> "Objectif $target"
    }
}

private fun resultText(plan: GoalPlan, average: String): String? = when (val result = plan.result) {
    is GoalResult.Needed ->
        "Note à obtenir ${if (plan.tests == 1) "au prochain contrôle" else "aux ${plan.tests} prochains contrôles"} : " +
            "${fmtGrade(result.value)}/20 minimum"
    GoalResult.Reached -> "Objectif atteint : votre moyenne est de $average/20"
    GoalResult.Impossible -> "Impossible à atteindre ${inTests(plan.tests)}, même avec 20/20"
    GoalResult.Unknown -> null
}

@Composable
fun GoalSheet(
    subject: Subject,
    current: GradeGoal?,
    onSave: suspend (target: Double, coef: Double, tests: Int?) -> Unit,
    onDelete: suspend () -> Unit,
    onClose: () -> Unit,
) {
    val maxGrade = LocalUser.current.goalMaxGrade
    val action = rememberAction()
    var target by rememberSaveable { mutableStateOf(fmtGrade(current?.target ?: suggestedTarget(subject.average))) }
    var coef by rememberSaveable { mutableStateOf(fmtGrade(current?.coef ?: 1.0)) }
    var tests by rememberSaveable { mutableStateOf(current?.tests) }
    val aim = number(target)?.takeIf { it in 0.1..20.0 }
    val weight = number(coef)?.takeIf { it in 0.1..100.0 }
    val plan = if (aim != null && weight != null) planGoal(subject.grades, aim, weight, tests, maxGrade) else null
    PanelSheet(
        onClose,
        if (current == null) "Fixer un objectif" else "Modifier l’objectif",
        subjectTitle(subject.name) + subject.average?.let { " (moyenne : ${fmtGrade(it)})" }.orEmpty(),
    ) {
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(12.dp)) {
            NumberField("Objectif", target, { target = it }, Modifier.weight(1f), suffix = "/20")
            NumberField("Coefficient par contrôle", coef, { coef = it }, Modifier.weight(1f), last = true)
        }
        val shown = tests ?: plan?.tests ?: 1
        SwitchItem(
            "Choisir le nombre de contrôles",
            tests != null,
            { tests = if (it) shown else null },
            text = if (tests == null) "Panel répartit l’objectif sur $shown contrôle${if (shown > 1) "s" else ""}." else null,
        )
        tests?.let { count -> Stepper("Contrôles", count, { tests = it }, 1..MAX_TESTS) }
        plan?.let { resultText(it, subject.average?.let(::fmtGrade).orEmpty()) }?.let {
            Notice(it, tone = if (plan.result == GoalResult.Impossible) Tone.ERROR else Tone.INFO, icon = R.drawable.ic_flag)
        }
        FormError(action.error)
        SubmitButton(
            "Valider",
            {
                action.run {
                    onSave(aim!!, weight!!, tests)
                    onClose()
                }
            },
            Modifier.fillMaxWidth(),
            action.busy,
            plan != null,
        )
        if (current != null) {
            SecondaryButton(
                "Supprimer l’objectif",
                {
                    action.run {
                        onDelete()
                        onClose()
                    }
                },
                Modifier.fillMaxWidth(),
                R.drawable.ic_delete,
                enabled = !action.busy,
            )
        }
    }
}

package app.panel.dashboard.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDialog
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.panel.dashboard.R
import app.panel.dashboard.domain.capitalized
import app.panel.dashboard.domain.fmtDayLong
import app.panel.dashboard.domain.fmtTime
import app.panel.dashboard.domain.pickerDate
import app.panel.dashboard.domain.pickerMillis
import app.panel.dashboard.ui.theme.card
import java.time.LocalDate
import java.time.LocalTime

private val FieldShape = RoundedCornerShape(16.dp)

@Composable
fun PanelField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    @DrawableRes icon: Int? = null,
    hint: String? = null,
    error: String? = null,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else 12,
    keyboard: KeyboardType = KeyboardType.Text,
    capitalization: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    ime: ImeAction = if (singleLine) ImeAction.Next else ImeAction.Default,
    autofill: ContentType? = null,
    enabled: Boolean = true,
    suffix: String? = null,
    onDone: (() -> Unit)? = null,
) = OutlinedTextField(
    value = value,
    onValueChange = onChange,
    modifier = modifier.fillMaxWidth().let { m -> if (autofill == null) m else m.semantics { contentType = autofill } },
    enabled = enabled,
    label = { Text(label) },
    leadingIcon = icon?.let { { PanelIcon(it) } },
    suffix = suffix?.let { { Text(it) } },
    supportingText = (error ?: hint)?.let { { Text(it) } },
    isError = error != null,
    singleLine = singleLine,
    minLines = minLines,
    maxLines = maxLines,
    shape = FieldShape,
    keyboardOptions = KeyboardOptions(
        capitalization = if (keyboard == KeyboardType.Text) capitalization else KeyboardCapitalization.None,
        autoCorrectEnabled = capitalization != KeyboardCapitalization.None,
        keyboardType = keyboard,
        imeAction = if (onDone != null) ImeAction.Go else ime,
    ),
    keyboardActions = KeyboardActions(onGo = { onDone?.invoke() }),
)

@Composable
fun PasswordField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    hint: String? = null,
    isNew: Boolean = false,
    onDone: (() -> Unit)? = null,
) {
    var visible by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = modifier.fillMaxWidth().semantics { contentType = if (isNew) ContentType.NewPassword else ContentType.Password },
        label = { Text(label) },
        leadingIcon = { PanelIcon(R.drawable.ic_key) },
        trailingIcon = {
            IconButton({ visible = !visible }) {
                PanelIcon(
                    if (visible) R.drawable.ic_visibility_off else R.drawable.ic_visibility,
                    if (visible) "Masquer le mot de passe" else "Afficher le mot de passe",
                )
            }
        },
        supportingText = hint?.let { { Text(it) } },
        singleLine = true,
        shape = FieldShape,
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(
            autoCorrectEnabled = false,
            keyboardType = KeyboardType.Password,
            imeAction = if (onDone != null) ImeAction.Go else ImeAction.Next,
        ),
        keyboardActions = KeyboardActions(onGo = { onDone?.invoke() }),
    )
}

@Composable
fun CheckRow(text: AnnotatedString, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier) = Row(
    modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(checked, role = Role.Checkbox, onValueChange = onChange),
    Arrangement.spacedBy(12.dp),
    Alignment.CenterVertically,
) {
    Checkbox(checked, null)
    Text(text, style = MaterialTheme.typography.bodyMedium)
}

@Composable
fun CheckRow(text: String, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier) =
    CheckRow(AnnotatedString(text), checked, onChange, modifier)

/** Choix unique parmi peu de valeurs : groupe de boutons reliés. */
@Composable
fun <T> ChoiceGroup(
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
) = Row(modifier.widthIn(max = 560.dp).fillMaxWidth(), Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
    options.forEachIndexed { index, (value, label) ->
        ToggleButton(
            checked = value == selected,
            onCheckedChange = { onSelect(value) },
            modifier = Modifier.weight(1f).heightIn(min = 48.dp).semantics {
                role = Role.RadioButton
                this.selected = value == selected
            },
            shapes = when (index) {
                0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                options.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
            },
            colors = ToggleButtonDefaults.colors(containerColor = MaterialTheme.colorScheme.card),
        ) { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
    }
}

/** Choix dans une liste plus longue. */
@Composable
fun <T> DropdownField(
    label: String,
    options: List<Pair<T, String>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { open = it }, modifier) {
        OutlinedTextField(
            value = options.find { it.first == selected }?.second.orEmpty(),
            onValueChange = {},
            readOnly = true,
            singleLine = true,
            label = { Text(label) },
            shape = FieldShape,
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
            modifier = Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
        )
        ExposedDropdownMenu(open, { open = false }) {
            options.forEach { (value, text) ->
                DropdownMenuItem(
                    text = { Text(text) },
                    onClick = {
                        onSelect(value)
                        open = false
                    },
                    trailingIcon = if (value == selected) ({ PanelIcon(R.drawable.ic_check) }) else null,
                )
            }
        }
    }
}

/** Champ qui ouvre un sélecteur : même apparence qu'un champ de texte. */
@Composable
private fun PickerField(label: String, value: String, @DrawableRes icon: Int, modifier: Modifier, onOpen: () -> Unit, trailing: @Composable (() -> Unit)? = null) =
    Box(modifier) {
        OutlinedTextField(
            value = value,
            onValueChange = {},
            readOnly = true,
            singleLine = true,
            label = { Text(label) },
            shape = FieldShape,
            leadingIcon = { PanelIcon(icon) },
            trailingIcon = trailing,
            modifier = Modifier.fillMaxWidth(),
        )
        // Le champ prend le toucher pour lui : un calque transparent ouvre le sélecteur.
        Box(
            Modifier.matchParentSize().padding(top = 8.dp, end = if (trailing == null) 0.dp else 48.dp)
                .clickable(onClickLabel = "Choisir", role = Role.Button, onClick = onOpen),
        )
    }

@Composable
fun DateField(
    label: String,
    value: LocalDate?,
    onChange: (LocalDate?) -> Unit,
    modifier: Modifier = Modifier,
    canClear: Boolean = false,
    min: LocalDate? = null,
    max: LocalDate? = null,
) {
    var open by rememberSaveable { mutableStateOf(false) }
    PickerField(
        label,
        value?.let { capitalized(fmtDayLong(it)) } ?: if (canClear) "Aucune" else "",
        R.drawable.ic_calendar_month,
        modifier,
        { open = true },
        if (canClear && value != null) ({ IconButton({ onChange(null) }) { PanelIcon(R.drawable.ic_close, "Effacer") } }) else null,
    )
    if (open) DateDialog(value, { onChange(it) }, { open = false }, min, max)
}

@Composable
fun DateDialog(value: LocalDate?, onPick: (LocalDate) -> Unit, onClose: () -> Unit, min: LocalDate? = null, max: LocalDate? = null) {
    val state = rememberDatePickerState(
        initialSelectedDateMillis = value?.let(::pickerMillis),
        selectableDates = object : SelectableDates {
            override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                val date = pickerDate(utcTimeMillis)
                return (min == null || date >= min) && (max == null || date <= max)
            }
        },
    )
    DatePickerDialog(
        onDismissRequest = onClose,
        confirmButton = {
            TextButton(
                enabled = state.selectedDateMillis != null,
                onClick = {
                    state.selectedDateMillis?.let { onPick(pickerDate(it)) }
                    onClose()
                },
            ) { Text("Choisir") }
        },
        dismissButton = { TextButton(onClose) { Text("Annuler") } },
    ) { DatePicker(state) }
}

@Composable
fun TimeField(label: String, value: LocalTime, onChange: (LocalTime) -> Unit, modifier: Modifier = Modifier) {
    var open by rememberSaveable { mutableStateOf(false) }
    PickerField(label, fmtTime(value), R.drawable.ic_schedule, modifier, { open = true })
    if (!open) return
    val state = rememberTimePickerState(value.hour, value.minute, is24Hour = true)
    TimePickerDialog(
        onDismissRequest = { open = false },
        title = { Text(label) },
        confirmButton = {
            TextButton({
                onChange(LocalTime.of(state.hour, state.minute))
                open = false
            }) { Text("Choisir") }
        },
        dismissButton = { TextButton({ open = false }) { Text("Annuler") } },
    ) { TimePicker(state) }
}

/** Nombre réglé par pas. */
@Composable
fun Stepper(
    label: String,
    value: Int,
    onChange: (Int) -> Unit,
    range: IntRange,
    modifier: Modifier = Modifier,
    step: Int = 1,
    format: (Int) -> String = Int::toString,
) = Row(modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
    FilledTonalIconButton({ onChange((value - step).coerceIn(range)) }, enabled = value > range.first) {
        PanelIcon(R.drawable.ic_remove, "$label : moins")
    }
    Text(
        format(value),
        style = MaterialTheme.typography.titleMediumEmphasized,
        textAlign = TextAlign.Center,
        modifier = Modifier.widthIn(min = 72.dp),
    )
    FilledTonalIconButton({ onChange((value + step).coerceIn(range)) }, enabled = value < range.last) {
        PanelIcon(R.drawable.ic_add, "$label : plus")
    }
}

/** Confirmation d'une action qui ne s'annule pas. */
@Composable
fun ConfirmDialog(
    title: String,
    text: String,
    confirm: String,
    onConfirm: suspend () -> Unit,
    onClose: () -> Unit,
    destructive: Boolean = true,
    @DrawableRes icon: Int? = null,
) {
    val action = rememberAction()
    AlertDialog(
        onDismissRequest = onClose,
        icon = icon?.let { { PanelIcon(it) } },
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(text)
                FormError(action.error)
            }
        },
        confirmButton = {
            TextButton(
                enabled = !action.busy,
                colors = if (destructive) {
                    ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)
                } else {
                    ButtonDefaults.textButtonColors()
                },
                onClick = {
                    action.run {
                        onConfirm()
                        onClose()
                    }
                },
            ) { Text(confirm) }
        },
        dismissButton = { TextButton(onClose) { Text("Annuler") } },
    )
}

@Composable
fun SecondaryButton(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, @DrawableRes icon: Int? = null, enabled: Boolean = true) =
    OutlinedButton(onClick, modifier.heightIn(min = 48.dp), enabled = enabled) {
        if (icon != null) PanelIcon(icon, modifier = Modifier.padding(end = 8.dp))
        Text(text)
    }

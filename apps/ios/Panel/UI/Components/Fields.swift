import SwiftUI

struct PasswordField: View {
    let label: String
    @Binding var text: String
    var isNew = false

    @State private var isVisible = false

    init(_ label: String, text: Binding<String>, isNew: Bool = false) {
        self.label = label
        _text = text
        self.isNew = isNew
    }

    var body: some View {
        HStack {
            Group {
                if isVisible { TextField(label, text: $text) } else { SecureField(label, text: $text) }
            }
            .textContentType(isNew ? .newPassword : .password)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            Button {
                isVisible.toggle()
            } label: {
                Image(systemName: isVisible ? "eye.slash" : "eye").frame(minWidth: 44, minHeight: 32).contentShape(.rect)
            }
            .buttonStyle(.borderless)
            .foregroundStyle(.secondary)
            .accessibilityLabel(isVisible ? "Masquer le mot de passe" : "Afficher le mot de passe")
        }
    }
}

struct CodeField: View {
    @Binding var code: String

    var body: some View {
        TextField("Code à 6 chiffres", text: $code)
            .keyboardType(.numberPad)
            .textContentType(.oneTimeCode)
            .font(.title2.monospacedDigit())
            .onChange(of: code) { _, value in
                let kept = String(value.filter { $0.isASCII && $0.isNumber }.prefix(6))
                if kept != value { code = kept }
            }
    }
}

/// Date facultative ou obligatoire, avec le sélecteur du système.
struct DayField: View {
    let label: String
    @Binding var day: Day?
    var range: ClosedRange<Day>?
    /// Jour proposé quand une date est ajoutée.
    var suggestion: Day

    init(_ label: String, day: Binding<Day?>, suggestion: Day, in range: ClosedRange<Day>? = nil) {
        self.label = label
        _day = day
        self.suggestion = suggestion
        self.range = range
    }

    var body: some View {
        Toggle(label, isOn: Binding { day != nil } set: { day = $0 ? suggestion : nil })
        if let value = day { DayPicker(label, day: Binding { value } set: { day = $0 }, in: range) }
    }
}

struct DayPicker: View {
    let label: String
    @Binding var day: Day
    var range: ClosedRange<Day>?

    init(_ label: String, day: Binding<Day>, in range: ClosedRange<Day>? = nil) {
        self.label = label
        _day = day
        self.range = range
    }

    var body: some View {
        let date = Binding { pickerDate(day) } set: { day = pickedDay($0) }
        let limits = range.map { pickerDate($0.lowerBound)...pickerDate($0.upperBound) } ?? .distantPast ... .distantFuture
        DatePicker(label, selection: date, in: limits, displayedComponents: .date)
    }
}

struct ClockPicker: View {
    let label: String
    @Binding var time: ClockTime

    init(_ label: String, time: Binding<ClockTime>) {
        self.label = label
        _time = time
    }

    var body: some View {
        DatePicker(
            label, selection: Binding { pickerDate(time) } set: { time = pickedTime($0) }, displayedComponents: .hourAndMinute
        )
    }
}

/// Nombre réglé par pas.
struct NumberStepper: View {
    let label: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    var step = 1
    var format: (Int) -> String = { "\($0)" }

    var body: some View {
        Stepper(value: $value, in: range, step: step) {
            LabeledContent(label) { Text(format(value)).monospacedDigit().contentTransition(.numericText()) }
        }
        .accessibilityValue(format(value))
    }
}

/// Confirmation d'une action qui ne s'annule pas ; l'échec s'affiche en haut de l'écran.
struct Confirmation: Identifiable {
    let id = UUID()
    let title: String
    let text: String
    let confirm: String
    var isDestructive = true
    let action: () async throws -> Void
}

extension View {
    func confirms(_ confirmation: Binding<Confirmation?>) -> some View { modifier(ConfirmationModifier(value: confirmation)) }
}

private struct ConfirmationModifier: ViewModifier {
    @Environment(Notifier.self) private var notifier
    @Binding var value: Confirmation?

    func body(content: Content) -> some View {
        content.alert(
            value?.title ?? "",
            isPresented: Binding { value != nil } set: { if !$0 { value = nil } },
            presenting: value
        ) { confirmation in
            Button(confirmation.confirm, role: confirmation.isDestructive ? .destructive : nil) {
                notifier.run(confirmation.action)
            }
            Button("Annuler", role: .cancel) {}
        } message: { confirmation in
            Text(confirmation.text)
        }
    }
}

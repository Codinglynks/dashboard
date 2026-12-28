import SwiftUI

private extension Navigator {
    /// Avec une école, Gmail s'ouvre par-dessus l'accueil ; sans elle, il a son onglet.
    func openGmail(_ linked: Integrations) {
        if linked.tabs.contains(.mail) { select(.mail) } else { open(.gmail) }
    }
}

struct TodayAgenda: View {
    @Environment(Navigator.self) private var navigator
    let view: TodayView?

    var body: some View {
        HomeSection("Agenda du jour", onOpen: { navigator.select(.agenda) }) {
            if let events = view?.events {
                if !events.ok {
                    EmptyRow(sectionError(events.error), icon: "info.circle")
                } else if let list = events.data, !list.isEmpty {
                    ForEach(list, id: \.self) { row($0) }
                } else {
                    EmptyRow("Rien de prévu aujourd’hui dans votre agenda.")
                }
            } else {
                SkeletonRows(count: 2)
            }
        }
    }

    private func row(_ event: CalendarEvent) -> some View {
        let zone = zoneOf(view?.timezone)
        let time = event.allDay ? "Journée" : "\(fmtTime(event.start, zone)) – \(fmtTime(event.end, zone))"
        let details = [time, event.location].compactMap(\.self).joined(separator: " • ")
        return HomeRow(
            icon: event.taskId == nil ? "calendar" : "checkmark.circle", color: .red, title: event.title, text: details
        )
    }
}

struct FreeTime: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    let slots: Loader<Part<FreeSlots>>

    var body: some View {
        HomeSection("Créneaux libres", onOpen: { navigator.select(.agenda) }) {
            if let part = slots.data {
                if part.ok, let free = part.data {
                    list(free)
                } else {
                    EmptyRow(sectionError(part.error), icon: "info.circle")
                }
            } else if let error = slots.error {
                ErrorView(error: error) { await slots.reload() }
            } else {
                SkeletonRows(count: 2)
            }
        }
    }

    @ViewBuilder
    private func list(_ free: FreeSlots) -> some View {
        CoursesNotice(free.coursesIssue)
        if free.slots.isEmpty {
            EmptyRow("Aucun créneau libre aujourd’hui.", icon: "calendar.badge.exclamationmark")
        } else {
            ForEach(free.slots, id: \.self) { row($0) }
        }
    }

    private func row(_ slot: Slot) -> some View {
        let zone = container.planner.state.zone
        return HomeRow(
            icon: "cup.and.saucer.fill",
            color: .green,
            title: "\(fmtTime(slot.start, zone)) – \(fmtTime(slot.end, zone))",
            detail: fmtDuration(durationMinutes(slot.start, slot.end))
        )
    }
}

struct PriorityTasks: View {
    @Environment(AppContainer.self) private var container
    @Environment(Navigator.self) private var navigator
    let view: TodayView?

    /// La liste partagée suit les cases cochées ; la réponse du jour en donne l'ordre.
    private var tasks: [PlannerTask]? {
        let known = container.planner.state.tasks ?? []
        return view?.tasks.prefix(6).map { task in known.first { $0.id == task.id } ?? task }
    }

    var body: some View {
        HomeSection("Tâches prioritaires", onOpen: { navigator.select(.notebook) }) {
            if let tasks {
                if tasks.isEmpty { EmptyRow("Aucune tâche en cours.") }
                ForEach(tasks) { TaskRow($0) }
            } else {
                SkeletonRows(count: 3)
            }
        }
    }
}

// MARK: - Mails

struct MailsToReply: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked
    let mails: TodayMails
    let zone: TimeZone

    var body: some View {
        HomeSection("Mails à répondre (\(mails.toReplyTotal))", onOpen: { navigator.openGmail(linked) }) {
            ForEach(mails.toReply) { HomeMail(mail: $0, zone: zone) }
        }
    }
}

struct UnreadMails: View {
    @Environment(Navigator.self) private var navigator
    @Environment(\.linked) private var linked
    let view: TodayView?

    private var title: String {
        let total = view?.mails.data?.unreadTotal ?? 0
        return total > 0 ? "Mails non lus (\(total))" : "Mails non lus"
    }

    var body: some View {
        HomeSection(title, onOpen: { navigator.openGmail(linked) }) {
            if let mails = view?.mails {
                if !mails.ok {
                    EmptyRow(sectionError(mails.error), icon: "info.circle")
                } else if let list = mails.data?.messages, !list.isEmpty {
                    ForEach(list.prefix(5)) { HomeMail(mail: $0, zone: zoneOf(view?.timezone)) }
                } else {
                    EmptyRow("Aucun mail non lu.")
                }
            } else {
                SkeletonRows(count: 3)
            }
        }
    }
}

private struct HomeMail: View {
    let mail: MailSummary
    let zone: TimeZone

    var body: some View {
        let reply = mail.reply.map { replyDetails($0, zone) }
        NavigationLink(value: Route.mailThread(mail.threadId ?? mail.id)) {
            HomeRow(
                icon: reply == nil ? "envelope.fill" : "arrowshape.turn.up.left.fill",
                color: reply == nil ? .blue : .orange,
                title: mail.subject?.nonBlank ?? "(sans objet)",
                text: text(reply?.text),
                textColor: reply?.isSoon == true ? .red : nil
            )
        }
    }

    /// Expéditeur, puis ce que demande la réponse ou la date du mail.
    private func text(_ reply: String?) -> String {
        let date: String? = if let reply {
            reply.nonEmpty ?? mail.date.map { fmtDayShort($0, zone) }
        } else {
            mail.date.map { fmtTime($0, zone) }
        }
        return [mail.fromName?.nonBlank ?? mail.fromAddr, date].compactMap(\.self).joined(separator: " • ")
    }
}

import Foundation
import Testing
@testable import Panel

/// Mêmes cas que apps/web/test/exam-changes.test.ts.
struct ExamChangesTests {
    private let today = Day(2027, 1, 4)

    private func plan(
        _ id: String = "p", ref: String = "1201:9107", date: String = "2027-01-12", dismissed: String? = nil
    ) -> RevisionPlan {
        RevisionPlan(id: id, homeworkRef: ref, subject: "MATHEMATIQUES", examDate: date, dismissedChange: dismissed)
    }

    private func exam(
        _ id: Int, _ date: String, _ subject: String = "MATHEMATIQUES", isExam: Bool = true, prefix: String = "1201"
    ) -> HomeworkItem {
        HomeworkItem(id: id, ref: "\(prefix):\(id)", date: Day(date)!, subject: subject, subjectCode: "", isExam: isExam)
    }

    private func upcoming(
        _ items: HomeworkItem..., student: Int = 1201, school: School = .ecoleDirecte, until: String? = nil
    ) -> UpcomingHomework {
        UpcomingHomework(student: student, school: school, until: until.flatMap { Day($0) }, items: items)
    }

    private var other: HomeworkItem { exam(1, "2027-01-06", "FRANCAIS", isExam: false) }

    private func change(_ list: UpcomingHomework?, _ plan: RevisionPlan? = nil) -> ExamChange? {
        followExams([plan ?? self.plan()], list, today).changes["p"]
    }

    @Test func rienASignalerALaMemeDate() {
        #expect(change(upcoming(exam(9107, "2027-01-12"))) == nil)
        #expect(change(upcoming(exam(9107, "2027-01-12", isExam: false))) == nil)
    }

    @Test func deplace() {
        let change = change(upcoming(exam(9107, "2027-01-14")))
        #expect(change?.key == "1201:9107@2027-01-14")
        #expect(change?.text(Day(2027, 1, 12)) == "Le contrôle du mardi 12 janvier est déplacé au jeudi 14 janvier.")
    }

    @Test func disparuAvecUnAutreControleDeLaMatiere() throws {
        let change = try #require(change(upcoming(
            exam(4, "2027-01-07", isExam: false),
            exam(2, "2027-01-13", "FRANCAIS"),
            exam(3, "2027-01-15", "Mathématiques"),
            exam(5, "2027-01-29")
        )))
        #expect(change == .moved(Exam(ref: "1201:3", date: Day(2027, 1, 15), subject: "Mathématiques"), sure: false))
        #expect(change.text().contains("semble déplacé au vendredi 15 janvier"))
    }

    @Test func disparuSansEquivalent() {
        #expect(change(upcoming(other)) == .cancelled)
        let plans = [plan(), plan("q", ref: "1201:9200", date: "2027-01-20")]
        #expect(followExams(plans, upcoming(exam(9200, "2027-01-20")), today).changes["p"] == .cancelled)
    }

    @Test func neConclutRienSansListeSure() {
        #expect(change(nil) == nil)
        #expect(change(upcoming()) == nil)
        #expect(change(upcoming(other, student: 120)) == nil)
        #expect(change(upcoming(other, school: .pronote)) == nil)
        #expect(change(upcoming(other), plan(date: "2027-01-02")) == nil)
        #expect(change(upcoming(other), plan(date: "2027-01-04")) == nil)
        #expect(change(upcoming(other, until: "2027-01-11")) == nil)
        #expect(change(upcoming(other, until: "2027-01-12")) == .cancelled)
    }

    @Test func enonceModifieDansPronote() {
        let list = upcoming(
            exam(77, "2027-01-12", prefix: "pronote:12"),
            exam(78, "2027-01-15", prefix: "pronote:12"),
            student: 12,
            school: .pronote
        )
        let followed = followExams([plan(ref: "pronote:12:55")], list, today)
        #expect(followed.plans.map(\.homeworkRef) == ["pronote:12:77"])
        #expect(followed.changes.isEmpty)
    }

    @Test func garderLePlanVautPourCeChangementSeulement() {
        let kept = plan(dismissed: "1201:9107@2027-01-14")
        #expect(change(upcoming(exam(9107, "2027-01-14")), kept) == nil)
        #expect(change(upcoming(exam(9107, "2027-01-18")), kept)?.key == "1201:9107@2027-01-18")
        #expect(change(upcoming(other), plan(dismissed: "cancelled")) == nil)
    }

    @Test func deuxPlansNeSuiventPasLeMemeControle() {
        let plans = [plan(), plan("q", ref: "1201:9108", date: "2027-01-19")]
        let changes = followExams(plans, upcoming(exam(3, "2027-01-15")), today).changes.values
        #expect(changes.count == 2)
        #expect(changes.count { $0 == .cancelled } == 1)
    }
}

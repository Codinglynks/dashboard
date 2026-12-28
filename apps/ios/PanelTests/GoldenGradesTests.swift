import Foundation
import Testing
@testable import Panel

private struct Golden: Decodable {
    let grades: [GradesCase]
    let goals: [GoalCase]
    let targets: [TargetsCase]
}

private struct GradesCase: Decodable {
    let raw: RawGrades
    let excluded: Set<String>
    let expected: ExpectedBook
}

private struct ExpectedBook: Decodable {
    let periods: [ExpectedPeriod]
    let badges: [String: Int]
}

private struct ExpectedPeriod: Decodable {
    let code: String
    let generalAverage: Double?
    let classGeneralAverage: Double?
    let streak: Int
    let maxStreak: Int
    let history: [Double?]
    let subjects: [ExpectedSubject]
}

private struct ExpectedSubject: Decodable {
    let code: String
    let name: String
    let average: Double?
    let classAverage: Double?
    let streak: Int
    let grades: [ExpectedGrade]
}

private struct ExpectedGrade: Decodable {
    let id: String
    let value: Double?
    let streak: String
    let badges: [String]
}

private struct GoalCase: Decodable {
    let grades: [GoalGrade]
    let target: Double
    let coef: Double
    let tests: Int?
    let maxGrade: Double
    let expected: ExpectedGoal
}

private struct GoalGrade: Decodable {
    let value: Double?
    let scale: Double
    let coef: Double
    let isSignificant: Bool
}

private struct ExpectedGoal: Decodable {
    let status: String
    let value: Double?
    let tests: Int
}

private struct TargetsCase: Decodable {
    let days: Int
    let count: Int
    let expected: [Int]
}

/// Le portage doit donner exactement les nombres du site.
struct GoldenGradesTests {
    private func golden() throws -> Golden { try JSONDecoder().decode(Golden.self, from: TestData.golden) }

    private func same(_ place: String, _ expected: Double?, _ actual: Double?) {
        #expect((expected == nil) == (actual == nil), "\(place)")
        guard let expected, let actual else { return }
        #expect(abs(expected - actual) <= 1e-9, "\(place)")
    }

    @Test func moyennesSeriesEtBadges() throws {
        let cases = try golden().grades
        #expect(!cases.isEmpty)
        for (index, sample) in cases.enumerated() {
            let book = gradeBook(sample.raw, excluded: sample.excluded)
            let periods = sample.expected.periods
            #expect(periods.map(\.code) == book.periods.map(\.key), "\(index)")
            for (expected, period) in zip(periods, book.periods) {
                comparePeriod("\(index) \(period.key)", expected, period)
            }
            for badge in Badge.allCases {
                let expected = try #require(sample.expected.badges[badge.rawValue])
                #expect(expected == book.badges[badge], "\(index) \(badge.rawValue)")
            }
        }
    }

    private func comparePeriod(_ place: String, _ expected: ExpectedPeriod, _ period: Period) {
        same("\(place) générale", expected.generalAverage, period.generalAverage)
        same("\(place) classe", expected.classGeneralAverage, period.classGeneralAverage)
        #expect(expected.streak == period.streak, "\(place) série")
        #expect(expected.maxStreak == period.maxStreak, "\(place) record")
        #expect(expected.history.count == period.history.count, "\(place)")
        for (average, point) in zip(expected.history, period.history) {
            same("\(place) historique", average, point.average)
        }
        #expect(expected.subjects.map(\.code) == period.subjects.map(\.key), "\(place)")
        for (wanted, subject) in zip(expected.subjects, period.subjects) {
            let at = "\(place) \(subject.key)"
            #expect(wanted.name == subject.name, "\(at)")
            same(at, wanted.average, subject.average)
            same("\(at) classe", wanted.classAverage, subject.classAverage)
            #expect(wanted.streak == subject.streak, "\(at)")
            #expect(wanted.grades.map(\.id) == subject.grades.map(\.id), "\(at)")
            for (grade, actual) in zip(wanted.grades, subject.grades) {
                same("\(at) \(actual.id)", grade.value, actual.value)
                #expect(grade.streak == actual.streak.rawValue.uppercased(), "\(at) \(actual.id)")
                #expect(grade.badges.count == actual.badges.count, "\(at) \(actual.id)")
            }
        }
    }

    @Test func objectifsDeMoyenne() throws {
        let cases = try golden().goals
        #expect(!cases.isEmpty)
        for (index, sample) in cases.enumerated() {
            let grades = sample.grades.map { grade -> Grade in
                Grade(
                    id: "", name: "", subjectKey: "", subjectName: "",
                    value: grade.value, scale: grade.scale, coef: grade.coef, isSignificant: grade.isSignificant
                )
            }
            let plan = planGoal(
                grades, target: sample.target, coef: sample.coef, tests: sample.tests, maxGrade: sample.maxGrade
            )
            #expect(sample.expected.tests == plan.tests, "\(index)")
            switch plan.result {
            case .needed(let value):
                #expect(sample.expected.status == "needed", "\(index)")
                same("\(index)", sample.expected.value, value)
            case .reached: #expect(sample.expected.status == "reached", "\(index)")
            case .impossible: #expect(sample.expected.status == "impossible", "\(index)")
            case .unknown: #expect(sample.expected.status == "unknown", "\(index)")
            }
        }
    }

    @Test func joursVisesAvantUnControle() throws {
        let cases = try golden().targets
        #expect(!cases.isEmpty)
        for sample in cases {
            #expect(sample.expected == revisionTargets(sample.days, sample.count), "\(sample.days) \(sample.count)")
        }
    }
}

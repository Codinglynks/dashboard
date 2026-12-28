import Foundation
import Testing
@testable import Panel

private struct RevisionReferences: Decodable {
    let revisions: [RevisionCase]
    let targets: [TargetCase]
}

private struct RevisionCase: Decodable {
    struct Expected: Decodable {
        let sessions: [Slot]
        let wanted: Int
        let alternative: Shorter?
    }

    struct Shorter: Decodable {
        let count: Int
        let minutes: Int
    }

    let examDate: String
    let availability: RevisionAvailability
    let now: Int
    let count: Int?
    let minutes: Int
    let kept: [Slot]
    let expected: Expected
}

private struct TargetCase: Decodable {
    let days: Int
    let count: Int
    let expected: [Int]
}

/// Le portage doit donner exactement les séances du site.
struct GoldenRevisionTests {
    private func references() throws -> RevisionReferences {
        try JSONDecoder().decode(RevisionReferences.self, from: TestData.golden)
    }

    private func times(_ slots: [Slot]) -> [[Int]] {
        slots.map { [instantOf($0.start).millis, instantOf($0.end).millis] }
    }

    @Test func seancesDeRevision() throws {
        let cases = try references().revisions
        #expect(!cases.isEmpty)
        for (index, reference) in cases.enumerated() {
            let examDate = try #require(Day(reference.examDate))
            let proposal = proposeRevision(
                examDate,
                reference.availability,
                now: reference.now,
                count: reference.count,
                minutes: reference.minutes,
                kept: reference.kept
            )
            let expected = reference.expected
            #expect(times(proposal.sessions) == times(expected.sessions), "\(index)")
            #expect(proposal.wanted == expected.wanted, "\(index)")
            let alternative = expected.alternative.map { Alternative(count: $0.count, minutes: $0.minutes) }
            #expect(proposal.alternative == alternative, "\(index)")
        }
    }

    @Test func joursVisesAvantUnControle() throws {
        let cases = try references().targets
        #expect(!cases.isEmpty)
        for reference in cases {
            let targets = revisionTargets(reference.days, reference.count)
            #expect(targets == reference.expected, "J-\(reference.days), \(reference.count) séances")
        }
    }
}

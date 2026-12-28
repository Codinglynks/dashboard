import Foundation
import Testing
@testable import Panel

struct PushMessageTests {
    @Test func litLeContenuDUneAlerte() {
        let message = PushMessage.parse(#"{"title":"Pour demain","body":"Devoirs : SVT","url":"/app/-/homeworks","tag":"reminder"}"#)
        #expect(message == PushMessage(title: "Pour demain", body: "Devoirs : SVT", url: "/app/-/homeworks", tag: "reminder"))
    }

    @Test func ignoreUnContenuIllisible() {
        #expect(PushMessage.parse("{") == nil)
        #expect(PushMessage.parse(#"{"title":" "}"#) == nil)
        #expect(PushMessage.parse(#"{"title":"Panel"}"#)?.url == "/")
    }

    @Test func partageLesDonneesDEssaiDAndroid() throws {
        #expect(try JSONSerialization.jsonObject(with: TestData.fixtures) is [String: Any])
        #expect(try JSONSerialization.jsonObject(with: TestData.golden) is [String: Any])
    }
}

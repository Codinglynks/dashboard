import Foundation
import Testing
@testable import Panel

struct PushCryptoTests {
    /// Exemple de la RFC 8291 (annexe A), aussi vérifié côté API et sur Android.
    private let message = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8w"
        + "EqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    private let keys = PushKeys(
        privateKey: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94",
        p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth: "BTBZMqHH6r4Tts7J_aSIgg"
    )

    @Test("déchiffre l'exemple de la RFC 8291")
    func example() throws {
        #expect(try PushCrypto.decrypt(message, keys) == "When I grow up, I want to be a watermelon")
    }

    @Test("refuse un message modifié, tronqué ou destiné à un autre appareil")
    func unreadable() {
        #expect(throws: (any Error).self) { try PushCrypto.decrypt(String(message.dropLast(3)) + "AAA", keys) }
        #expect(throws: (any Error).self) { try PushCrypto.decrypt(message, PushCrypto.generate()) }
        for text in ["", "AAAA", "pas du base64", String(message.prefix(100))] {
            #expect(throws: PushCrypto.Unreadable.self) { try PushCrypto.decrypt(text, keys) }
        }
    }

    @Test("crée des clés au format attendu par l'API")
    func generated() {
        let generated = (0..<50).map { _ in PushCrypto.generate() }
        for key in generated {
            #expect(key.p256dh.count == 87)
            #expect(key.auth.count == 22)
            #expect(Data(base64Url: key.p256dh)?.first == 4)
        }
        #expect(generated[0] != generated[1])
    }
}

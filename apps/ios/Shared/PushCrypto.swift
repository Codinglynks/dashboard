import CryptoKit
import Foundation

/// Clés de cet appareil, en base64url. La clé privée ne le quitte jamais.
struct PushKeys: Codable, Equatable, Sendable {
    let privateKey: String
    let p256dh: String
    let auth: String
}

/// Déchiffre les notifications, chiffrées par l'API comme pour un navigateur (RFC 8291 et 8188,
/// apps/api/src/lib/webpush.ts). Apple achemine le message sans pouvoir le lire.
enum PushCrypto {
    struct Unreadable: Error {}

    private static let saltLength = 16
    private static let pointLength = 65
    private static let headerLength = saltLength + 4 + 1 + pointLength
    private static let tagLength = 16
    private static let lastRecord: UInt8 = 2

    static func generate() -> PushKeys {
        let key = P256.KeyAgreement.PrivateKey()
        return PushKeys(
            privateKey: key.rawRepresentation.base64Url,
            p256dh: key.publicKey.x963Representation.base64Url,
            auth: SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) }.base64Url
        )
    }

    /// Lève une erreur si le message n'est pas pour cet appareil.
    static func decrypt(_ message: String, _ keys: PushKeys) throws -> String {
        guard let data = Data(base64Url: message),
              let secret = Data(base64Url: keys.auth),
              let receiver = Data(base64Url: keys.p256dh),
              let privateKey = Data(base64Url: keys.privateKey)
        else { throw Unreadable() }
        let body = [UInt8](data)
        guard body.count > headerLength + tagLength, Int(body[saltLength + 4]) == pointLength else { throw Unreadable() }
        let salt = Data(body[..<saltLength])
        let sender = Data(body[(headerLength - pointLength)..<headerLength])

        let shared = try P256.KeyAgreement.PrivateKey(rawRepresentation: privateKey)
            .sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(x963Representation: sender))
        let input = shared.hkdfDerivedSymmetricKey(
            using: SHA256.self, salt: secret, sharedInfo: info("WebPush: info") + receiver + sender, outputByteCount: 32
        )
        let contentKey = derive(input, salt, "Content-Encoding: aes128gcm", 16)
        let nonce = derive(input, salt, "Content-Encoding: nonce", 12).withUnsafeBytes { Data($0) }
        let plain = try AES.GCM.open(
            AES.GCM.SealedBox(
                nonce: AES.GCM.Nonce(data: nonce),
                ciphertext: body[headerLength..<(body.count - tagLength)],
                tag: body[(body.count - tagLength)...]
            ),
            using: contentKey
        )
        guard let end = plain.lastIndex(where: { $0 != 0 }), plain[end] == lastRecord,
              let text = String(data: plain[..<end], encoding: .utf8)
        else { throw Unreadable() }
        return text
    }

    private static func derive(_ input: SymmetricKey, _ salt: Data, _ name: String, _ length: Int) -> SymmetricKey {
        HKDF<SHA256>.deriveKey(inputKeyMaterial: input, salt: salt, info: info(name), outputByteCount: length)
    }

    private static func info(_ name: String) -> Data { Data(name.utf8) + [0] }
}

extension Data {
    var base64Url: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    init?(base64Url text: String) {
        let base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        self.init(base64Encoded: base64 + String(repeating: "=", count: (4 - base64.count % 4) % 4))
    }
}

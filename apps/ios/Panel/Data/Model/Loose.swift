import Foundation

/*
 * École Directe et Pronote renvoient le même champ tantôt en nombre, en texte ou en booléen. Ces lecteurs acceptent les
 * trois et ne font jamais échouer une page entière pour un champ inattendu.
 */

/// Valeur simple, en texte ; nil pour un objet, un tableau ou `null`.
private struct Scalar: Decodable {
    let text: String?

    init(from decoder: any Decoder) throws {
        guard let container = try? decoder.singleValueContainer() else {
            text = nil
            return
        }
        if let value = try? container.decode(String.self) {
            text = value
        } else if let value = try? container.decode(Int.self) {
            text = String(value)
        } else if let value = try? container.decode(Double.self) {
            text = String(value)
        } else if let value = try? container.decode(Bool.self) {
            text = String(value)
        } else {
            text = nil
        }
    }
}

@propertyWrapper
struct LooseString: Decodable, Hashable, Sendable {
    var wrappedValue: String

    init(wrappedValue: String) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        wrappedValue = try Scalar(from: decoder).text ?? ""
    }
}

@propertyWrapper
struct LooseInt: Decodable, Hashable, Sendable {
    var wrappedValue: Int

    init(wrappedValue: Int) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        wrappedValue = try Scalar(from: decoder).text.flatMap(Double.init).flatMap { Int(exactly: $0.rounded(.towardZero)) } ?? 0
    }
}

@propertyWrapper
struct LooseBool: Decodable, Hashable, Sendable {
    var wrappedValue: Bool

    init(wrappedValue: Bool) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        let text = try Scalar(from: decoder).text
        wrappedValue = text == "true" || text == "1"
    }
}

/// Comme `LooseBool`, mais vrai si le champ est absent.
@propertyWrapper
struct LooseTrue: Decodable, Hashable, Sendable {
    var wrappedValue: Bool

    init(wrappedValue: Bool) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        wrappedValue = try LooseBool(from: decoder).wrappedValue
    }
}

/// Objet attendu mais remplacé par une chaîne ou un tableau vide : nil.
@propertyWrapper
struct ObjectOrNil<Value: Decodable>: Decodable {
    var wrappedValue: Value?

    init(wrappedValue: Value?) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        let isObject = (try? decoder.container(keyedBy: AnyKey.self)) != nil
        wrappedValue = isObject ? try Value(from: decoder) : nil
    }

    private struct AnyKey: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }

        init?(stringValue: String) {
            self.stringValue = stringValue
        }

        init?(intValue: Int) {
            nil
        }
    }
}

extension ObjectOrNil: Equatable where Value: Equatable {}
extension ObjectOrNil: Hashable where Value: Hashable {}
extension ObjectOrNil: Sendable where Value: Sendable {}

// MARK: - Champs absents

/// Valeur d'un champ absent ou `null`.
protocol HasDefault: Decodable {
    static var fallback: Self { get }
}

extension Array: HasDefault where Element: Decodable {
    static var fallback: Self { [] }
}

extension Dictionary: HasDefault where Key: Decodable, Value: Decodable {
    static var fallback: Self { [:] }
}

extension Bool: HasDefault {
    static var fallback: Bool { false }
}

extension Int: HasDefault {
    static var fallback: Int { 0 }
}

extension String: HasDefault {
    static var fallback: String { "" }
}

/// Une valeur ajoutée par une version plus récente de l'API devient la valeur d'office.
protocol LenientEnum: RawRepresentable, HasDefault where RawValue == String {}

extension LenientEnum {
    init(from decoder: any Decoder) throws {
        self = try Self(rawValue: decoder.singleValueContainer().decode(String.self)) ?? .fallback
    }
}

/// Champ facultatif : la valeur d'office de son type s'il est absent.
@propertyWrapper
struct OrDefault<Value: HasDefault>: Decodable {
    var wrappedValue: Value

    init(wrappedValue: Value) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        wrappedValue = try Value(from: decoder)
    }
}

extension OrDefault: Equatable where Value: Equatable {}
extension OrDefault: Hashable where Value: Hashable {}
extension OrDefault: Sendable where Value: Sendable {}

protocol Fallback {
    associatedtype Value: Decodable
    static var value: Value { get }
}

/// Champ facultatif dont la valeur d'office n'est pas celle de son type : `@Or<IsTrue> var complete = true`.
@propertyWrapper
struct Or<Source: Fallback>: Decodable {
    var wrappedValue: Source.Value

    init(wrappedValue: Source.Value) {
        self.wrappedValue = wrappedValue
    }

    init(from decoder: any Decoder) throws {
        wrappedValue = try Source.Value(from: decoder)
    }
}

extension Or: Equatable where Source.Value: Equatable {}
extension Or: Hashable where Source.Value: Hashable {}
extension Or: Sendable where Source.Value: Sendable {}

enum IsTrue: Fallback {
    static let value = true
}

// Appelés par le code que Swift génère pour `Decodable`, à la place des lectures qui exigent le champ.
extension KeyedDecodingContainer {
    func decode(_ type: LooseString.Type, forKey key: Key) throws -> LooseString {
        try decodeIfPresent(type, forKey: key) ?? LooseString(wrappedValue: "")
    }

    func decode(_ type: LooseInt.Type, forKey key: Key) throws -> LooseInt {
        try decodeIfPresent(type, forKey: key) ?? LooseInt(wrappedValue: 0)
    }

    func decode(_ type: LooseBool.Type, forKey key: Key) throws -> LooseBool {
        try decodeIfPresent(type, forKey: key) ?? LooseBool(wrappedValue: false)
    }

    func decode(_ type: LooseTrue.Type, forKey key: Key) throws -> LooseTrue {
        try decodeIfPresent(type, forKey: key) ?? LooseTrue(wrappedValue: true)
    }

    func decode<Value>(_ type: ObjectOrNil<Value>.Type, forKey key: Key) throws -> ObjectOrNil<Value> {
        try decodeIfPresent(type, forKey: key) ?? ObjectOrNil(wrappedValue: nil)
    }

    func decode<Value>(_ type: OrDefault<Value>.Type, forKey key: Key) throws -> OrDefault<Value> {
        try decodeIfPresent(type, forKey: key) ?? OrDefault(wrappedValue: .fallback)
    }

    func decode<Source>(_ type: Or<Source>.Type, forKey key: Key) throws -> Or<Source> {
        try decodeIfPresent(type, forKey: key) ?? Or(wrappedValue: Source.value)
    }
}

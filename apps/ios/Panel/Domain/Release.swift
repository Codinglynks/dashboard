private struct Version {
    let numbers: [Int]
    let isPreview: Bool

    init?(_ text: String) {
        guard let match = text.prefixMatch(of: #/(\d+)\.(\d+)\.(\d+)(-)?/#),
              let major = Int(match.output.1), let minor = Int(match.output.2), let patch = Int(match.output.3)
        else { return nil }
        numbers = [major, minor, patch]
        isPreview = match.output.4 != nil
    }
}

/// La version installée contient-elle cette release ? Ses notes ne s'affichent qu'une fois installée.
func includesRelease(_ installed: String, _ release: String) -> Bool {
    guard let current = Version(installed), let target = Version(release) else { return false }
    if current.numbers != target.numbers { return target.numbers.lexicographicallyPrecedes(current.numbers) }
    // 1.2.1-nightly.<commit> précède la release 1.2.1 ; 1.2.0+<commit> suit la 1.2.0.
    return !current.isPreview || target.isPreview
}

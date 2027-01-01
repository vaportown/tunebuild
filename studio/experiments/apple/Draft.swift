import Foundation

/// A recovery file is always a standalone project. It never grants access
/// to the original file or silently overwrites it on restoration.
struct Draft: Sendable {
    let id: UUID
    init(_ id: UUID = UUID()) { self.id = id }

#if CHECK
    static let root = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
#else
    static let root = URL.applicationSupportDirectory
        .appending(path: "build.tune.studio.local/Drafts", directoryHint: .isDirectory)
#endif
    var url: URL { Self.root.appending(path: id.uuidString + ".tune.json") }
    var exists: Bool { FileManager.default.fileExists(atPath: url.path) }

    static func available() -> [Draft] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
        return names.compactMap { name in
            guard let id = UUID(uuidString: String(name.prefix(36))),
                  Draft(id).url.lastPathComponent == name else { return nil }
            return Draft(id)
        }
    }

    // A discarded scene no longer has a restoration ID. Atomically adopt
    // one of its drafts under the new scene's ID before opening the view.
    func recoverOrphan(excluding reserved: Set<UUID>) {
        guard !exists, let orphan = Self.available().first(where: { !reserved.contains($0.id) }) else { return }
        try? FileManager.default.moveItem(at: orphan.url, to: url)
    }

    func write(_ project: Project) throws {
        let manager = FileManager.default
        var directory = Self.root
        try manager.createDirectory(at: directory, withIntermediateDirectories: true,
                                    attributes: [.posixPermissions: 0o700])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try directory.setResourceValues(values)
        try Data(project.text.utf8).write(to: url, options: [.atomic, .completeFileProtection])
    }

    func remove() {
        if exists { try? FileManager.default.removeItem(at: url) }
    }

    /// Keep incompatible projects available to export, without repeatedly
    /// trying to open them or overwriting them with a new scene's edits.
    func setAside() throws -> URL {
        let saved = Self.root.appending(path: "Unopened-\(UUID().uuidString).tune.json")
        try FileManager.default.moveItem(at: url, to: saved)
        return saved
    }
}

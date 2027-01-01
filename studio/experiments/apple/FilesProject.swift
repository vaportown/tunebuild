import Foundation

/// Keep the URL only for this scene's lifetime. Files providers coordinate
/// access, and an outside edit always takes priority over an in-place save.
struct FilesProject: Sendable {
    let url: URL
    let original: Project

    static func open(_ url: URL) async throws -> FilesProject {
        try await coordinate(url, writing: false) { local in
            FilesProject(url: url, original: try Project(reading: local))
        }
    }

    func save(_ project: Project) async throws -> FilesProject {
        try await Self.coordinate(url, writing: true) { local in
            try original.checkUnchanged(at: local)
            try Data(project.text.utf8).write(to: local, options: .atomic)
            return FilesProject(url: url, original: project)
        }
    }

    static func readMIDI(_ url: URL) async throws -> Data {
        try await coordinate(url, writing: false) { try Project.readMIDI($0) }
    }

    private static func coordinate<T: Sendable>(
        _ url: URL, writing: Bool, body: @escaping @Sendable (URL) throws -> T
    ) async throws -> T {
        guard url.isFileURL, ["", "localhost"].contains(url.host ?? "") else { throw ProjectError.invalid }
        return try await Task.detached {
            let access = url.startAccessingSecurityScopedResource()
            defer { if access { url.stopAccessingSecurityScopedResource() } }
            let coordinator = NSFileCoordinator()
            var error: NSError?
            var result: Result<T, Error>?
            let apply: (URL) -> Void = { local in result = Result { try body(local) } }
            if writing {
                coordinator.coordinate(writingItemAt: url, options: .forReplacing, error: &error, byAccessor: apply)
            } else {
                coordinator.coordinate(readingItemAt: url, options: [], error: &error, byAccessor: apply)
            }
            if let error { throw error }
            guard let result else { throw ProjectError.invalid }
            return try result.get()
        }.value
    }
}

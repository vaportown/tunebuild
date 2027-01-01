import Foundation

enum ProjectError: LocalizedError {
    case tooLarge, invalid, unavailable, changed, missingEditor, invalidExport, reopen, conflict, midi, draft, noMIDI

    var errorDescription: String? {
        switch self {
        case .tooLarge: "Choose a TuneBuild project up to 2 MiB."
        case .invalid: "Choose a valid TuneBuild project."
        case .unavailable: "The editor is unavailable. Reopen the project to try again."
        case .changed: "The project changed during the save. Save again to include the edits."
        case .missingEditor: "The app is missing its offline editor."
        case .invalidExport: "This export has an unsupported file type, size, or name."
        case .reopen: "To reload the saved project, close this document and reopen the file. Save a copy first to keep your edits."
        case .conflict: "The file on disk changed or moved. Save a copy to protect both versions."
        case .midi: "Choose a MIDI file up to 2 MiB."
        case .draft: "The local draft could not be updated. Save your project before closing."
        case .noMIDI: "Connect a MIDI keyboard and turn on MIDI input again."
        }
    }
}

/// The renderer suggests a leaf name. Only the native picker chooses the destination.
struct Export {
    let name: String
    let bytes: Data

    init(project: Project) {
        name = "Project.tune.json"
        bytes = Data(project.text.utf8)
    }

    init(_ body: Any) throws {
        guard let fields = body as? [String: String], fields.count == 2,
              let name = fields["name"], Self.validName(name),
              let text = fields["base64"] else { throw ProjectError.invalidExport }
        let suffix = name.lowercased()
        let limit = suffix.hasSuffix(".tune.json") ? Project.limit :
            (suffix.hasSuffix(".vstpreset") ? 1024 * 1024 : 16 * 1024 * 1024)
        guard text.utf8.count <= (limit + 2) / 3 * 4,
              let data = Data(base64Encoded: text), data.count <= limit else { throw ProjectError.invalidExport }
        if suffix.hasSuffix(".tune.json") {
            _ = try Project(data: data)
        } else if suffix.hasSuffix(".wav") {
            guard data.count >= 44, data.starts(with: "RIFF".utf8),
                  data.dropFirst(8).starts(with: "WAVE".utf8) else { throw ProjectError.invalidExport }
        } else if suffix.hasSuffix(".mid") || suffix.hasSuffix(".midi") {
            guard data.count >= 14, data.starts(with: "MThd".utf8) else { throw ProjectError.invalidExport }
        } else if suffix.hasSuffix(".vstpreset") {
            guard data.count >= 48, data.starts(with: "VST3".utf8) else { throw ProjectError.invalidExport }
        } else { throw ProjectError.invalidExport }
        self.name = name
        bytes = data
    }

    static func validName(_ name: String) -> Bool {
        !name.hasPrefix(".") && name.utf8.count <= 180 &&
            !name.unicodeScalars.contains {
                "/\\:".unicodeScalars.contains($0) || CharacterSet.controlCharacters.contains($0)
            }
    }
}

/// The host checks the envelope. The shared project reader validates its contents.
struct Project: Sendable, Equatable {
    static let limit = 2 * 1024 * 1024
    let text: String

    init(data: Data) throws {
        guard data.count <= Self.limit else { throw ProjectError.tooLarge }
        guard let utf8 = String(data: data, encoding: .utf8),
              let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              object["version"] != nil, object["key"] == nil else { throw ProjectError.invalid }
        text = utf8
    }

    init(reading url: URL) throws {
        try self.init(data: Self.read(url, limit: Self.limit))
    }

    func checkUnchanged(at url: URL) throws {
        guard let value = try? Project(reading: url), text.utf8.elementsEqual(value.text.utf8)
        else { throw ProjectError.conflict }
    }

    static func readMIDI(_ url: URL) throws -> Data {
        guard let bytes = try? read(url, limit: 2 * 1024 * 1024), bytes.count >= 14,
              bytes.starts(with: "MThd".utf8) else { throw ProjectError.midi }
        return bytes
    }

    private static func read(_ url: URL, limit: Int) throws -> Data {
        guard url.isFileURL, ["", "localhost"].contains(url.host ?? "") else { throw ProjectError.invalid }
        // A coordinated URL can retain the size of the previous inode after
        // an atomic save. Read fresh attributes for the file we're opening.
        let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
        guard attributes[.type] as? FileAttributeType == .typeRegular,
              let size = attributes[.size] as? Int else { throw ProjectError.invalid }
        guard size <= limit else { throw ProjectError.tooLarge }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        let bytes = try file.read(upToCount: limit + 1) ?? Data()
        guard bytes.count == size else { throw ProjectError.invalid }
        return bytes
    }
}

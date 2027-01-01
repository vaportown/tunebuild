import Foundation

/// Only the picker receives a URL. Keep one file in flight per WebKit view.
@MainActor
final class AudioExport {
    static let limit = 180_633_644
    static let chunk = 256 * 1024
    private struct Stream {
        let url: URL
        let handle: FileHandle
        let size: Int
        var received = 0
        var header = Data()
    }
    private var stream: Stream?
    private var choosing = false
    var active: Bool { stream != nil }
    var choose: (URL) async throws -> Bool = { _ in false }

    func receive(_ body: Any) async throws -> Bool {
        do {
            guard let fields = body as? [String: Any], !choosing else { throw ProjectError.invalidExport }
            switch fields["op"] as? String {
            case "begin":
                guard stream == nil, fields.count == 3,
                      let name = fields["name"] as? String, Export.validName(name), name.lowercased().hasSuffix(".wav"),
                      let size = fields["size"] as? Int, (44...Self.limit).contains(size)
                else { throw ProjectError.invalidExport }
                let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                        attributes: [.posixPermissions: 0o700])
                let url = directory.appending(path: name)
                do {
                    try Data().write(to: url, options: [.withoutOverwriting, .completeFileProtection])
                    stream = Stream(url: url, handle: try FileHandle(forWritingTo: url), size: size)
                } catch {
                    try? FileManager.default.removeItem(at: directory)
                    throw error
                }
            case "append":
                guard var current = stream, fields.count == 2,
                      let text = fields["base64"] as? String, text.utf8.count <= (Self.chunk + 2) / 3 * 4,
                      let data = Data(base64Encoded: text), !data.isEmpty, data.count <= Self.chunk,
                      current.received + data.count <= current.size else { throw ProjectError.invalidExport }
                current.header.append(data.prefix(12 - current.header.count))
                try current.handle.write(contentsOf: data)
                current.received += data.count
                stream = current
            case "end":
                guard let current = stream, fields.count == 1, current.received == current.size,
                      current.header.starts(with: "RIFF".utf8), current.header.dropFirst(8).starts(with: "WAVE".utf8),
                      current.header.withUnsafeBytes({ $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self) })
                        == UInt32(current.size - 8).littleEndian else { throw ProjectError.invalidExport }
                try current.handle.close()
                stream = nil
                choosing = true
                defer {
                    choosing = false
                    try? FileManager.default.removeItem(at: current.url.deletingLastPathComponent())
                }
                return try await choose(current.url)
            case "abort": abort()
            default: throw ProjectError.invalidExport
            }
            return true
        } catch {
            abort()
            throw error
        }
    }

    func abort() {
        guard let current = stream else { return }
        stream = nil
        try? current.handle.close()
        try? FileManager.default.removeItem(at: current.url.deletingLastPathComponent())
    }
}

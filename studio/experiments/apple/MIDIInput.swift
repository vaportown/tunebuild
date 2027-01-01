import CoreMIDI
import Foundation

/// One armed view at a time. No client or port exists until the user opts in.
@MainActor
final class MIDIInput {
    static let shared = MIDIInput()
    private weak var editor: Editor?
    private var client = MIDIClientRef()
    private var port = MIDIPortRef()

    private var session = UUID()
    struct Note: Equatable, Sendable {
        let pitch, velocity, channel: Int
    }

    nonisolated static func notes(_ list: UnsafePointer<MIDIEventList>) -> [Note] {
        var notes: [Note] = []
        // The visitor runs synchronously. Only copied values cross to the UI.
        withUnsafeMutablePointer(to: &notes) { output in
            MIDIEventListForEachEvent(list, { context, _, message in
                guard let context, message.type == .channelVoice1, message.channelVoice1.status == .noteOn else { return }
                let event = message.channelVoice1
                guard event.note.velocity > 0 else { return }
                context.assumingMemoryBound(to: [Note].self).pointee.append(
                    Note(pitch: Int(event.note.number), velocity: Int(event.note.velocity), channel: Int(event.channel)))
            }, output)
        }
        return notes
    }

    private nonisolated static func receive(_ session: UUID) -> MIDIReceiveBlock {
        { list, _ in
            let notes = MIDIInput.notes(list)
            guard !notes.isEmpty else { return }
            DispatchQueue.main.async {
                let receiver = MIDIInput.shared
                guard receiver.session == session, let editor = receiver.editor, editor.acceptsInput() else { return }
                for note in notes {
                    editor.noteOn(note.pitch, velocity: note.velocity, channel: note.channel)
                }
            }
        }
    }

    func toggle(_ next: Editor) throws {
        if let editor {
            stop(editor)
            if editor === next { return }
        }
        session = UUID()
        guard client != 0 || MIDIClientCreateWithBlock("TuneBuild" as CFString, &client, nil) == noErr,
              MIDIInputPortCreateWithProtocol(client, "Step input" as CFString, ._1_0, &port, Self.receive(session)) == noErr
        else { throw ProjectError.noMIDI }
        var connected = false
        for index in 0..<MIDIGetNumberOfSources() {
            if MIDIPortConnectSource(port, MIDIGetSource(index), nil) == noErr { connected = true }
        }
        guard connected else {
            MIDIPortDispose(port)
            port = 0
            throw ProjectError.noMIDI
        }
        editor = next
        next.indicateMIDI(true)
    }

    func stop(_ current: Editor) {
        guard editor === current else { return }
        editor = nil
        MIDIPortDispose(port)
        port = 0
        current.indicateMIDI(false)
    }
}

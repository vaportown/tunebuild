import AppKit
import UniformTypeIdentifiers
import WebKit
import os

@objc(TuneDocument)
final class TuneDocument: NSDocument, WKUIDelegate, NSOpenSavePanelDelegate {
    // AppKit may open a file off the main thread. Hand off only checked bytes.
    private nonisolated let input = OSAllocatedUnfairLock<(project: Project?, live: Bool)>(initialState: (nil, false))
    private var saving: Project?
    private var original: Project?
    private var openingMIDI: Data?
    var recovery = Draft()
    private(set) var editor: Editor?

    nonisolated override func read(from url: URL, ofType typeName: String) throws {
        let project = try Project(reading: url)
        try input.withLock { state in
            guard !state.live else { throw ProjectError.reopen }
            state.project = project
        }
    }

    // AppKit clears its change count as soon as a synchronous revert succeeds.
    // Only WebKit can validate and replace a live project, and it does so asynchronously.
    override func revert(toContentsOf url: URL, ofType typeName: String) throws {
        guard editor == nil else { throw ProjectError.reopen }
        try super.revert(toContentsOf: url, ofType: typeName)
    }

    override func makeWindowControllers() {
        guard editor == nil else { return }
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1080, height: 720),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        window.contentMinSize = NSSize(width: 320, height: 440)
        window.center()
        let editor = Editor()
        self.editor = editor
        editor.draft = recovery
        editor.view.uiDelegate = self
        window.contentView = editor.view
        addWindowController(NSWindowController(window: window))
        editor.acceptsInput = { [weak window] in
            NSApp.isActive && window?.isKeyWindow == true && window?.attachedSheet == nil
        }
        editor.onAction = { [weak self] action in
            switch action {
            case .new: NSDocumentController.shared.newDocument(nil)
            case .open: NSDocumentController.shared.openDocument(nil)
            case .save: self?.save(nil)
            case .saveCopy: self?.saveAs(nil)
            case .importMIDI: self?.importMIDI(nil)
            case .midiInput: self?.toggleMIDI(nil)
            case .create: self?.createOnline(nil)
            case .clone: self?.cloneOnline(nil)
            }
        }
        editor.onReady = { [weak self, weak editor] recovered in
            guard let self, let editor else { return }
            if recovered && !isDocumentEdited { updateChangeCount(.changeDone) }
            if let bytes = openingMIDI {
                openingMIDI = nil
                Task {
                    do { try await editor.importMIDI(bytes) }
                    catch { self.presentError(error) }
                }
            }
        }
        editor.onChange = { [weak self] in self?.updateChangeCount(.changeDone) }
        editor.onUnreadableDraft = { [weak window] url in
            guard let window else { return }
            let alert = NSAlert()
            alert.messageText = "This build could not open a local draft."
            alert.informativeText = "Studio kept the draft. Try opening it in the build that created it."
            alert.addButton(withTitle: "Show in Finder")
            alert.addButton(withTitle: "Close")
            alert.beginSheetModal(for: window) { choice in
                if choice == .alertFirstButtonReturn { NSWorkspace.shared.activateFileViewerSelecting([url]) }
            }
        }
        editor.onDownload = { [weak window] file in
            guard let window, window.attachedSheet == nil else { return false }
            let picker = NSSavePanel()
            picker.nameFieldStringValue = file.name
            let suffix = (file.name as NSString).pathExtension
            if let type = UTType(filenameExtension: suffix) { picker.allowedContentTypes = [type] }
            guard await picker.beginSheetModal(for: window) == .OK, let url = picker.url else { return false }
            try file.bytes.write(to: url, options: .atomic)
            return true
        }
        editor.audioExport.choose = { [weak window] file in
            guard let window, window.attachedSheet == nil else { return false }
            let picker = NSSavePanel()
            picker.allowedContentTypes = [.wav]
            picker.nameFieldStringValue = file.lastPathComponent
            guard await picker.beginSheetModal(for: window) == .OK,
                  let destination = picker.url, destination.isFileURL else { return false }
            try await Task.detached {
                try Data(contentsOf: file, options: .alwaysMapped).write(to: destination, options: .atomic)
            }.value
            return true
        }
        editor.onError = { [weak self, weak window] error in
            guard let self, let window else { return }
            NSAlert(error: error).beginSheetModal(for: window) { [weak self] _ in
                if self?.isDocumentEdited == false { self?.close() }
            }
        }
        let initial = input.withLock { state in
            defer { state = (nil, true) }
            return state.project
        }
        original = initial
        editor.start(initial)
    }

    private static let patchExtensions = ["txl", "txl1", "txl2", "vstpreset"]

    // The JSON type also covers Studio projects. Narrow the picker and the
    // WebKit file grant to Texel downloads before the editor checks the bytes.
    static func acceptsPatch(_ url: URL) -> Bool {
        url.isFileURL && (url.lastPathComponent.lowercased().hasSuffix(".texel.json") ||
                          patchExtensions.contains(url.pathExtension.lowercased()))
    }

    static func acceptsSound(_ url: URL) -> Bool {
        acceptsPatch(url) || (url.isFileURL && url.pathExtension.lowercased() == "wav")
    }

    func panel(_ sender: Any, shouldEnable url: URL) -> Bool {
        !(sender is NSOpenPanel) || url.hasDirectoryPath || Self.acceptsSound(url)
    }

    // The Texel builder can select up to six WAV takes at a time.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        guard webView === editor?.view, frame.isMainFrame,
              let window = webView.window, window.attachedSheet == nil else { return nil }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.allowedContentTypes = parameters.allowsMultipleSelection ? [.wav] :
            [.wav, .json] + Self.patchExtensions.compactMap { UTType(filenameExtension: $0) }
        panel.delegate = self
        guard await panel.beginSheetModal(for: window) == .OK, (1...6).contains(panel.urls.count),
              panel.urls.allSatisfy(Self.acceptsSound) else { return nil }
        return panel.urls
    }

    override func prepareSavePanel(_ panel: NSSavePanel) -> Bool {
        guard super.prepareSavePanel(panel) else { return false }
        if fileURL == nil { panel.nameFieldStringValue = "Untitled.tune.json" }
        return true
    }

    override func save(to url: URL, ofType typeName: String, for operation: NSDocument.SaveOperationType,
                       completionHandler: @escaping (Error?) -> Void) {
        guard let editor, editor.ready else { return completionHandler(ProjectError.unavailable) }
        Task {
            do {
                let snapshot = try await editor.snapshot()
                let revision = editor.revision
                guard saving == nil else { throw ProjectError.changed }
                // A renamed or externally replaced file must not quietly receive
                // our last in-memory version. Save As can still pick another URL.
                if fileURL?.standardizedFileURL == url.standardizedFileURL {
                    try original?.checkUnchanged(at: url)
                }
                saving = snapshot
                super.save(to: url, ofType: typeName, for: operation) { [self] error in
                    self.saving = nil
                    // Copies and recovery files leave the open document unsaved.
                    if error == nil, operation != .saveToOperation, operation != .autosaveElsewhereOperation {
                        self.original = snapshot
                        editor.saved(snapshot, at: revision)
                    }
                    completionHandler(error)
                }
            } catch { completionHandler(error) }
        }
    }

    override func data(ofType typeName: String) throws -> Data {
        guard let saving else { throw ProjectError.unavailable }
        return Data(saving.text.utf8)
    }

    @objc func stopPlayback(_ sender: Any?) { editor?.stop() }

    @objc func createOnline(_ sender: Any?) { make(.create) }
    @objc func cloneOnline(_ sender: Any?) { make(.clone) }
    @objc func accountOnline(_ sender: Any?) { make(.account) }

    private func make(_ route: Make.Route) {
        guard let editor, editor.ready else { return }
        editor.stop()
        MIDIInput.shared.stop(editor)
        Task { await editor.checkpoint() }
        MakeWindow.shared.open(route)
    }

    @objc func studioCommand(_ item: NSMenuItem) {
        guard let key = item.representedObject as? String, let command = Editor.Command(rawValue: key) else { return }
        editor?.command(command)
    }

    @objc func toggleMIDI(_ sender: Any?) {
        guard let editor, editor.ready else { return }
        do { try MIDIInput.shared.toggle(editor) }
        catch { presentError(error) }
    }

    @objc func importMIDI(_ sender: Any?) {
        guard let window = editor?.view.window, window.attachedSheet == nil else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.midi]
        panel.beginSheetModal(for: window) { [weak self] result in
            guard result == .OK, let url = panel.url else { return }
            do {
                let bytes = try Project.readMIDI(url)
                // Keep the current file and undo history in their own window.
                let document = try Self.untitled()
                document.openingMIDI = bytes
                document.makeWindowControllers()
                document.showWindows()
            } catch { self?.presentError(error) }
        }
    }

    static func untitled() throws -> TuneDocument {
        let controller = NSDocumentController.shared
        guard let document = try controller.makeUntitledDocument(ofType: "public.json") as? TuneDocument
        else { throw ProjectError.unavailable }
        controller.addDocument(document)
        return document
    }

    override func close() {
        if editor?.ready == true { recovery.remove() }
        editor?.close()
        editor = nil
        super.close()
    }
}

#if !CHECK
@main
@MainActor
final class MacApp: NSObject, NSApplicationDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = MacApp()
        app.delegate = delegate
        _ = NSDocumentController.shared
        app.setActivationPolicy(.regular)
        app.mainMenu = menus()
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationShouldOpenUntitledFile(_ sender: NSApplication) -> Bool { Draft.available().isEmpty }

    func applicationDidFinishLaunching(_ notification: Notification) {
        for draft in Draft.available() {
            do {
                let document = try TuneDocument.untitled()
                document.recovery = draft
                document.makeWindowControllers()
                document.showWindows()
            } catch { NSApp.presentError(error) }
        }
    }

    func applicationWillResignActive(_ notification: Notification) {
        for case let document as TuneDocument in NSDocumentController.shared.documents where document.isDocumentEdited {
            Task { await document.editor?.checkpoint() }
        }
    }

    private static func menus() -> NSMenu {
        let main = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let value = NSMenu(title: title)
            main.addItem(withTitle: title, action: nil, keyEquivalent: "").submenu = value
            return value
        }
        let app = menu("TuneBuild")
        app.addItem(withTitle: "Hide TuneBuild", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit TuneBuild", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = menu("File")
        func command(_ menu: NSMenu, _ title: String, _ key: String, _ command: Editor.Command) {
            let item = menu.addItem(withTitle: title, action: #selector(TuneDocument.studioCommand(_:)), keyEquivalent: key)
            item.representedObject = command.rawValue
        }
        file.addItem(withTitle: "New", action: #selector(NSDocumentController.newDocument(_:)), keyEquivalent: "n")
        file.addItem(withTitle: "Open…", action: #selector(NSDocumentController.openDocument(_:)), keyEquivalent: "o")
        file.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        file.addItem(.separator())
        file.addItem(withTitle: "Create or edit online…", action: #selector(TuneDocument.createOnline(_:)), keyEquivalent: "N")
        file.addItem(withTitle: "Clone a recording…", action: #selector(TuneDocument.cloneOnline(_:)), keyEquivalent: "L")
        file.addItem(withTitle: "Account…", action: #selector(TuneDocument.accountOnline(_:)), keyEquivalent: "")
        file.addItem(.separator())
        file.addItem(withTitle: "Save", action: #selector(NSDocument.save(_:)), keyEquivalent: "s")
        file.addItem(withTitle: "Save as…", action: #selector(NSDocument.saveAs(_:)), keyEquivalent: "S")
        file.addItem(.separator())
        file.addItem(withTitle: "Import MIDI…", action: #selector(TuneDocument.importMIDI(_:)), keyEquivalent: "i")
        command(file, "Export MIDI…", "M", .exportMidi)
        command(file, "Export WAV…", "E", .exportWav)
        let edit = menu("Edit")
        command(edit, "Undo", "z", .undo)
        command(edit, "Redo", "Z", .redo)
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select all", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        edit.addItem(.separator())
        command(edit, "Insert bar", "I", .insertBar)
        command(edit, "Copy bar", "D", .copyBar)
        command(edit, "Delete bar", "", .deleteBar)
        let transport = menu("Transport")
        command(transport, "Play or stop", "\r", .play)
        command(transport, "Audition", "A", .audition)
        transport.addItem(withTitle: "Stop playback", action: #selector(TuneDocument.stopPlayback(_:)), keyEquivalent: ".")
        command(transport, "Previous bar", "[", .previousBar)
        command(transport, "Next bar", "]", .nextBar)
        transport.addItem(withTitle: "Toggle MIDI input", action: #selector(TuneDocument.toggleMIDI(_:)), keyEquivalent: "K")
        let window = menu("Window")
        window.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        NSApplication.shared.windowsMenu = window
        return main
    }
}
#endif

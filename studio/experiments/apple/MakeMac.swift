import UniformTypeIdentifiers
import AppKit
import WebKit

@MainActor
final class MakeWindow: NSWindowController, NSWindowDelegate {
    static let shared = MakeWindow()
    let make = Make()
    private let status = NSTextField(labelWithString: "")

    private init() {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760),
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        super.init(window: window)
        window.title = "TuneBuild     tune.build"
        window.contentMinSize = NSSize(width: 370, height: 440)
        window.center()
        window.isReleasedWhenClosed = false
        window.delegate = self
        guard let content = window.contentView else { return }
        let back = NSButton(title: "Back to Studio", target: self, action: #selector(done))
        let account = NSButton(title: "Account", target: self, action: #selector(showAccount))
        let reload = NSButton(title: "Reload", target: self, action: #selector(refresh))
        status.lineBreakMode = .byTruncatingTail
        status.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        status.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let bar = NSStackView(views: [back, status, account, reload])
        let view = make.view
        for item in [bar, view] {
            item.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(item)
        }
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: content.topAnchor, constant: 8),
            bar.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 12),
            bar.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -12),
            view.topAnchor.constraint(equalTo: bar.bottomAnchor, constant: 8),
            view.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            view.bottomAnchor.constraint(equalTo: content.bottomAnchor)
        ])
        make.onStatus = { [weak self] message in
            self?.status.stringValue = message
            self?.status.toolTip = message
        }
        make.onConfirm = { [weak self] message in await self?.confirm(message) == true }
        make.onSave = { [weak self] file in try await self?.save(file) == true }
        make.onCopy = { data in
            let document = try await Self.importCopy(data)
            document.showWindows()
        }
        make.openBrowser = { [weak self] url in
            Task {
                if await self?.confirm("Open tune.build in your default browser?") == true {
                    NSWorkspace.shared.open(url)
                }
            }
        }
    }

    required init?(coder: NSCoder) { nil }

    func open(_ route: Make.Route) {
        showWindow(nil)
        make.open(route)
    }

    func windowWillClose(_ notification: Notification) { make.hide() }
    func windowDidResignKey(_ notification: Notification) { make.interrupt() }
    func windowDidBecomeKey(_ notification: Notification) { make.resume() }

    @objc private func done() { window?.performClose(nil) }
    @objc private func showAccount() { make.open(.account) }

    @objc private func refresh() {
        Task {
            guard !make.busy else { return }
            if !make.loaded { make.reload(); return }
            if await confirm("Reload tune.build? Unsaved changes on this page will be lost.") { make.reload() }
        }
    }

    private func confirm(_ message: String) async -> Bool {
        guard let window, window.isVisible, window.attachedSheet == nil else { return false }
        let alert = NSAlert()
        alert.messageText = "tune.build"
        alert.informativeText = message
        alert.addButton(withTitle: "Continue")
        alert.addButton(withTitle: "Cancel")
        return await alert.beginSheetModal(for: window) == .alertFirstButtonReturn
    }

    private func save(_ file: URL) async throws -> Bool {
        guard let window, window.isVisible, window.attachedSheet == nil else { return false }
        let picker = NSSavePanel()
        picker.nameFieldStringValue = file.lastPathComponent
        if let type = UTType(filenameExtension: file.pathExtension) { picker.allowedContentTypes = [type] }
        guard await picker.beginSheetModal(for: window) == .OK, let url = picker.url, url.isFileURL else { return false }
        try await Task.detached {
            let manager = FileManager.default
            if manager.fileExists(atPath: url.path) {
                _ = try manager.replaceItemAt(url, withItemAt: file)
            } else {
                try manager.moveItem(at: file, to: url)
            }
        }.value
        return true
    }

    // Confirm success only after the offline reader accepts the complete song.
    static func importCopy(_ bytes: Data) async throws -> TuneDocument {
        let document = try TuneDocument.untitled()
        document.makeWindowControllers()
        do {
            guard let editor = document.editor else { throw ProjectError.unavailable }
            let previous = editor.onError
            var failed = false
            editor.onError = { _ in failed = true }
            let timeout = ContinuousClock.now + .seconds(20)
            while !editor.ready {
                guard !failed, ContinuousClock.now < timeout else { throw ProjectError.unavailable }
                try await Task.sleep(for: .milliseconds(30))
            }
            editor.onError = previous
            try await editor.importMIDI(bytes)
            if !document.isDocumentEdited { document.updateChangeCount(.changeDone) }
            return document
        } catch {
            document.close()
            throw error
        }
    }
}

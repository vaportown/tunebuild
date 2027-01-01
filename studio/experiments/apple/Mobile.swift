import UIKit
import WebKit
import AVFAudio
import UniformTypeIdentifiers

@main
final class MobileApp: UIResponder, UIApplicationDelegate {
    func application(_ app: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = StudioScene.self
        return config
    }
}

final class StudioScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var studio: StudioController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let studio = StudioController()
        let id = UUID(uuidString: session.persistentIdentifier) ?? UUID()
        studio.editor.draft = Draft(id)
        if !studio.editor.draft.exists {
            // A discarded scene can leave a recoverable file. Never claim
            // another open scene's draft.
            let reserved = Set(UIApplication.shared.openSessions.compactMap { UUID(uuidString: $0.persistentIdentifier) })
            studio.editor.draft.recoverOrphan(excluding: reserved)
        }
        self.studio = studio
        if let url = options.urlContexts.first?.url { studio.requestOpen(url) }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = studio
        window.overrideUserInterfaceStyle = .dark
        self.window = window
        window.makeKeyAndVisible()
#if CHECK
        Task { await Check.run(studio.editor) }
#endif
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        if let url = contexts.first?.url { studio?.requestOpen(url) }
    }

    func sceneWillResignActive(_ scene: UIScene) { studio?.interrupt() }
    func sceneDidBecomeActive(_ scene: UIScene) { studio?.online?.make.resume() }
    func sceneDidDisconnect(_ scene: UIScene) {
        studio?.disconnect()
        studio = nil
        window = nil
    }
}

final class StudioController: UIViewController, UIDocumentPickerDelegate {
    let editor = Editor()
    private(set) var online: MakeMobile?
    private var makeNavigation: UINavigationController?
    private var dirty = false
    private var saving = false
    private var opening = false
    private var file: FilesProject? { didSet { configureSave() } }
    private var pending: URL?
    private var export: CheckedContinuation<URL?, Never>?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 15 / 255, green: 17 / 255, blue: 22 / 255, alpha: 1)
        editor.onAction = { [weak self] in self?.performAction($0) }
        editor.onChange = { [weak self] in self?.dirty = true }
        editor.onReady = { [weak self] recovered in
            guard let self else { return }
            if recovered { dirty = true }
            configureSave()
            if let url = pending { requestOpen(url) }
        }
        editor.acceptsInput = { [weak self] in
            self?.view.window?.windowScene?.activationState == .foregroundActive &&
                self?.view.window?.isKeyWindow == true && self?.presentedViewController == nil
        }
        editor.onError = { [weak self] error in self?.report(error) }
        editor.onUnreadableDraft = { [weak self] url in
            let alert = UIAlertController(title: "This build could not open a local draft.",
                message: "Save a copy and try opening it in the build that created it.", preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Close", style: .cancel))
            alert.addAction(UIAlertAction(title: "Save a copy…", style: .default) { [weak self] _ in
                Task { _ = await self?.choose(url) }
            })
            self?.present(alert, animated: true)
        }
        editor.onDownload = { [weak self] file in try await self?.save(file) != nil }
        editor.audioExport.choose = { [weak self] url in await self?.choose(url) != nil }
        let web = editor.view
        web.isOpaque = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let area = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: area.topAnchor),
            web.bottomAnchor.constraint(equalTo: area.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: area.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: area.trailingAnchor)
        ])
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        for name in [AVAudioSession.interruptionNotification, AVAudioSession.routeChangeNotification,
                     AVAudioSession.mediaServicesWereResetNotification] {
            NotificationCenter.default.addObserver(self, selector: #selector(audioChanged(_:)), name: name, object: session)
        }
        editor.start()
    }

    @objc private nonisolated func audioChanged(_ notification: Notification) {
        if notification.name == AVAudioSession.interruptionNotification,
           notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt != AVAudioSession.InterruptionType.began.rawValue { return }
        if notification.name == AVAudioSession.routeChangeNotification,
           notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt != AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue { return }
        Task { @MainActor [weak self] in self?.interrupt() }
    }

    func interrupt() {
        online?.make.interrupt()
        editor.stop()
        MIDIInput.shared.stop(editor)
        if dirty { Task { await editor.checkpoint() } }
    }

    func disconnect() {
        online?.close()
        online = nil
        makeNavigation = nil
        discardExport()
        editor.stop()
        MIDIInput.shared.stop(editor)
        Task {
            await editor.checkpoint()
            editor.close()
        }
    }

    private func configureSave() {
        editor.view.callAsyncJavaScript("document.getElementById('save-copy').hidden = hidden",
                                        arguments: ["hidden": file == nil], in: nil, in: .defaultClient,
                                        completionHandler: nil)
    }

    override var keyCommands: [UIKeyCommand]? {
        let keys = ["n", "o", "s", "i", ".", "z", "[", "]", "\r"].map {
            UIKeyCommand(input: $0, modifierFlags: .command, action: #selector(shortcut(_:)))
        }
        return keys + ["z", "s", "a", "i", "d", "k"].map {
            UIKeyCommand(input: $0, modifierFlags: [.command, .shift], action: #selector(shortcut(_:)))
        }
    }

    @objc private func shortcut(_ command: UIKeyCommand) {
        guard presentedViewController == nil else { return }
        let shift = command.modifierFlags.contains(.shift)
        switch command.input?.lowercased() {
        case "n": performAction(.new)
        case "o": performAction(.open)
        case "s": performAction(shift ? .saveCopy : .save)
        case "i" where !shift: performAction(.importMIDI)
        case "k": performAction(.midiInput)
        case "z": editor.command(shift ? .redo : .undo)
        case "[": editor.command(.previousBar)
        case "]": editor.command(.nextBar)
        case "i": editor.command(.insertBar)
        case "d": editor.command(.copyBar)
        case "a": editor.command(.audition)
        case "\r": editor.command(.play)
        case ".": editor.stop()
        default: break
        }
    }

    private func performAction(_ action: Editor.Action) {
        guard editor.ready, presentedViewController == nil, export == nil, !saving, !opening else { return }
        switch action {
        case .new: replace(with: nil)
        case .open: pick()
        case .save, .saveCopy: Task { await saveProject(copy: action == .saveCopy) }
        case .importMIDI: pick(midi: true)
        case .midiInput:
            do { try MIDIInput.shared.toggle(editor) } catch { report(error) }
        case .create: showMake(.create)
        case .clone: showMake(.clone)
        }
    }

    private func showMake(_ route: Make.Route) {
        interrupt()
        let page = online ?? MakeMobile()
        online = page
        page.onExit = { [weak self] in
            guard let self, let url = pending else { return }
            requestOpen(url)
        }
        page.make.copyPrompt = { [weak self] in
            self?.dirty == true ? "Replace your unsaved Studio edits with a four-track MIDI copy?" :
                "Open a four-track MIDI copy as a new Studio project?"
        }
        page.make.onCopy = { [weak self, weak page] bytes in
            guard let self, let page, page === online, page.make.active else { throw ProjectError.unavailable }
            try await importCopy(bytes)
            page.done()
        }
        let navigation = makeNavigation ?? UINavigationController(rootViewController: page)
        makeNavigation = navigation
        navigation.modalPresentationStyle = .fullScreen
        present(navigation, animated: true) { page.make.open(route) }
    }

    func importCopy(_ bytes: Data) async throws {
        guard editor.ready, !saving, !opening, export == nil else { throw ProjectError.unavailable }
        opening = true
        defer { opening = false }
        try await editor.importMIDI(bytes)
        file = nil
        dirty = true
    }

    private func report(_ error: Error) {
        let alert = UIAlertController(title: "TuneBuild", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }

    private func pick(midi: Bool = false) {
        guard editor.ready else { return }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: midi ? [.midi] : [.json], asCopy: false)
        picker.delegate = self
        present(picker, animated: true)
    }

    private func saveProject(copy: Bool) async {
        guard editor.ready, export == nil, !saving, !opening else { return }
        saving = true
        defer { saving = false }
        do {
            let project = try await editor.snapshot()
            let revision = editor.revision
            if let file, !copy {
                self.file = try await file.save(project)
            } else {
                guard let url = try await save(Export(project: project)), file == nil else { return }
                file = FilesProject(url: url, original: project)
            }
            editor.saved(project, at: revision)
            dirty = revision != editor.revision
        } catch { report(error) }
    }

    private func save(_ file: Export) async throws -> URL? {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        let url = directory.appending(path: file.name)
        defer { try? FileManager.default.removeItem(at: directory) }
        try file.bytes.write(to: url, options: [.atomic, .completeFileProtection])
        return await choose(url)
    }

    private func choose(_ url: URL) async -> URL? {
        guard export == nil, presentedViewController == nil else { return nil }
        return await withCheckedContinuation { done in
            export = done
            let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
            picker.delegate = self
            present(picker, animated: true)
        }
    }

    func discardExport(saved: URL? = nil) {
        export?.resume(returning: saved)
        export = nil
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { discardExport() }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if export != nil {
            discardExport(saved: urls.first)
            return
        }
        if let url = urls.first { requestOpen(url) }
    }

    func requestOpen(_ url: URL) {
        guard editor.ready, online?.make.active != true else { pending = url; return }
        pending = nil
        guard !saving, export == nil, !opening else { return }
        replace(with: url)
    }

    private func replace(with url: URL?) {
        guard dirty else { open(url); return }
        let alert = UIAlertController(title: "Replace unsaved edits?", message: nil, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: url == nil ? "New project" : "Open file",
                                      style: .destructive) { [weak self] _ in self?.open(url) })
        present(alert, animated: true)
    }

    private func open(_ url: URL?) {
        guard !saving, !opening else { return }
        opening = true
        let version = editor.revision
        Task {
            defer { opening = false }
            do {
                if let url {
                    if ["mid", "midi"].contains(url.pathExtension.lowercased()) {
                        let bytes = try await FilesProject.readMIDI(url)
                        guard version == editor.revision else { throw ProjectError.changed }
                        try await editor.importMIDI(bytes)
                        file = nil
                        dirty = true
                        return
                    }
                    let opened = try await FilesProject.open(url)
                    guard version == editor.revision else { throw ProjectError.changed }
                    try await editor.load(opened.original)
                    file = opened
                } else {
                    try await editor.newProject()
                    file = nil
                }
                dirty = false
            } catch { report(error) }
        }
    }
}

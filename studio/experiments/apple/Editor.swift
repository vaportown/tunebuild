import WebKit

/// Each document owns a separate web process view and nonpersistent store.
@MainActor
final class Editor: NSObject, WKNavigationDelegate {
    enum Action: String {
        case new, open, save, create, clone
        case saveCopy = "save-copy", importMIDI = "import-midi", midiInput = "midi-input"
    }
    enum Command: String {
        case undo, redo, play, audition, stop, previousBar, nextBar, insertBar, copyBar, deleteBar, exportMidi, exportWav
    }
    private enum Phase { case opening, ready, failed, closed }
    private var phase = Phase.opening
    private var initial: Project?
    private var baseline: Project?
    private var liveDraft: Project?
    private var recovering = false
    private var capture: Task<Void, Never>?
    private var generation = 0
    private var pendingDraft = false
    private var failedCapture = false
    var draft = Draft()
    let audioExport = AudioExport()
    private(set) var revision = 0
    var ready: Bool { phase == .ready }
    let view: WKWebView
    var onAction: (Action) -> Void = { _ in }
    var onChange: () -> Void = {}
    var onReady: (Bool) -> Void = { _ in }
    var onUnreadableDraft: (URL) -> Void = { _ in }
    var acceptsInput: () -> Bool = { false }
    var onError: (Error) -> Void = { _ in }
    var onDownload: (Export) async throws -> Bool = { _ in false }

    // WebKit retains message handlers. Keep the document's lifecycle independent.
    private final class Inbox: NSObject, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
        weak var editor: Editor?

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let editor, editor.ready, message.webView === editor.view, message.frameInfo.isMainFrame,
                  let event = message.body as? String else { return }
            if message.name == "studio", event == "changed" {
                editor.revision += 1
                editor.onChange()
                editor.scheduleDraft()
            } else if message.name == "studioFile", let action = Action(rawValue: event) {
                editor.onAction(action)
            }
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
            guard let editor, editor.ready, message.webView === editor.view, message.frameInfo.isMainFrame
            else { return (nil, ProjectError.invalidExport.localizedDescription) }
            do {
                if message.name == "studioAudio" {
                    return (try await editor.audioExport.receive(message.body), nil)
                }
                guard message.name == "studioDownload" else { throw ProjectError.invalidExport }
                return (try await editor.onDownload(Export(message.body)), nil)
            }
            catch { return (nil, "The file could not be saved.") }
        }
    }

    override init() {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.mediaTypesRequiringUserActionForPlayback = .all
        let inbox = Inbox()
        config.userContentController.add(inbox, name: "studio")
        config.userContentController.add(inbox, contentWorld: .defaultClient, name: "studioFile")
        config.userContentController.addScriptMessageHandler(inbox, contentWorld: .page, name: "studioDownload")
        config.userContentController.addScriptMessageHandler(inbox, contentWorld: .page, name: "studioAudio")
        config.userContentController.addUserScript(WKUserScript(source: "window.tuneNative = true",
                                                               injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Keep document commands in a separate world. The page can request
        // exports with a picker but cannot save over the open file by script.
        config.userContentController.addUserScript(WKUserScript(source: """
            document.addEventListener('click', event => {
                const id = event.target.closest('button')?.id;
                if (!['new','open','save','save-copy','import-midi','midi-input','create','clone'].includes(id)) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                if (event.isTrusted) window.webkit.messageHandlers.studioFile.postMessage(id);
            }, true);
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .defaultClient))
        config.userContentController.addUserScript(WKUserScript(source: """
            const arm = document.createElement('button');
            arm.id = 'midi-input';
            arm.textContent = 'MIDI in';
            arm.setAttribute('aria-pressed','false');
            document.getElementById('files').append(arm);
            const online = document.createElement('nav');
            online.setAttribute('aria-label','Online tools on tune.build');
            for (const [id, label] of [['create','Create or edit'],['clone','Clone']]) {
                const button = document.createElement('button');
                button.id = id;
                button.textContent = label + ' ↗';
                button.title = label + ' on tune.build';
                button.className = 'faint';
                online.append(button);
            }
            document.querySelector('header').append(online);
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
#if os(iOS)
        config.userContentController.addUserScript(WKUserScript(source: """
            const copy = document.createElement('button');
            copy.id = 'save-copy';
            copy.textContent = 'Save a copy…';
            copy.hidden = true;
            document.getElementById('files').append(copy);
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
#endif
        view = WKWebView(frame: CGRect(x: 0, y: 0, width: 1080, height: 720), configuration: config)
        super.init()
        inbox.editor = self
        view.navigationDelegate = self
    }

    func start(_ project: Project? = nil) {
        guard phase == .opening,
              let url = Bundle.main.url(forResource: "Studio", withExtension: "html"),
              let html = try? String(contentsOf: url, encoding: .utf8) else {
            fail(ProjectError.missingEditor)
            return
        }
        recovering = liveDraft != nil || draft.exists
        initial = project
        baseline = project
        // No file URL or read grant. The bundle embeds the player and Wasm.
        view.loadHTMLString(html, baseURL: nil)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard phase == .opening, action.targetFrame?.isMainFrame == true,
              action.request.url?.absoluteString == "about:blank" else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard phase == .opening else { return }
        Task {
            do {
                let ok = try await view.callAsyncJavaScript("""
                    const end = Date.now() + 15000;
                    while (!window.tuneStudio && Date.now() < end)
                        await new Promise(resolve => setTimeout(resolve, 30));
                    return ['newProject','load','snapshot','saved','recovered','stop','command','importMidi','noteOn']
                        .every(k => typeof window.tuneStudio?.[k] === 'function');
                    """, arguments: [:], contentWorld: .page)
                guard ok as? Bool == true else { throw ProjectError.unavailable }
                var unopened: URL?
                if recovering {
                    do {
                        let project = try liveDraft ?? Project(reading: draft.url)
                        try await apply(project)
                        _ = try await view.callAsyncJavaScript("window.tuneStudio.recovered()", contentWorld: .page)
                    } catch is ProjectError {
                        unopened = try draft.setAside()
                        recovering = false
                        liveDraft = nil
                    }
                }
                if !recovering, let initial { try await apply(initial) }
                guard phase == .opening else { return }
                initial = nil
                phase = .ready
                onReady(recovering)
                if let unopened { onUnreadableDraft(unopened) }
            } catch { fail(error) }
        }
    }

    private func apply(_ project: Project) async throws {
        let result = try await view.callAsyncJavaScript("""
            try { return window.tuneStudio.load(JSON.parse(text)) === true }
            catch { return false }
            """, arguments: ["text": project.text], contentWorld: .page)
        guard result as? Bool == true else { throw ProjectError.invalid }
    }

    func load(_ project: Project) async throws {
        guard ready else { throw ProjectError.unavailable }
        try await apply(project)
        markClean(project)
    }

    func newProject() async throws {
        guard ready else { throw ProjectError.unavailable }
        let result = try await view.callAsyncJavaScript("return window.tuneStudio.newProject()", contentWorld: .page)
        guard result as? Bool == true else { throw ProjectError.unavailable }
        markClean(nil)
    }

    private func markClean(_ project: Project?) {
        capture?.cancel()
        generation += 1
        pendingDraft = false
        liveDraft = nil
        baseline = project
        failedCapture = false
        draft.remove()
    }

    func saved(_ project: Project, at version: Int? = nil) {
        guard ready else { return }
        baseline = project
        if version == nil || version == revision { markClean(project) }
        view.callAsyncJavaScript("window.tuneStudio.saved(JSON.parse(text))", arguments: ["text": project.text],
                                 in: nil, in: .page, completionHandler: nil)
    }

    func snapshot(commitInput: Bool = true) async throws -> Project {
        guard ready else { throw ProjectError.unavailable }
        // A keyboard save may arrive before the title or tempo field loses focus.
        if commitInput {
            _ = try await view.callAsyncJavaScript("document.activeElement?.blur()", contentWorld: .page)
        }
        let version = revision
        let result = try await view.callAsyncJavaScript("""
            const text = JSON.stringify(window.tuneStudio.snapshot());
            return text.length <= limit ? text : null;
            """, arguments: ["limit": Project.limit], contentWorld: .page)
        guard ready else { throw ProjectError.unavailable }
        guard version == revision else { throw ProjectError.changed }
        guard let text = result as? String else { throw ProjectError.tooLarge }
        return try Project(data: Data(text.utf8))
    }

    // Coalesce input bursts. A completed save, replacement, or later edit
    // invalidates an outstanding WebKit response before it can restore stale bytes.
    private func scheduleDraft() {
        capture?.cancel()
        generation += 1
        pendingDraft = true
        capture = Task { [weak self] in await self?.checkpoint(debounce: true) }
    }

    func checkpoint(debounce: Bool = false) async {
        guard !Task.isCancelled, ready, pendingDraft else { return }
        let expected = generation
        do {
            let snapshot = try await snapshot(commitInput: false)
            guard !Task.isCancelled, ready, expected == generation, pendingDraft else { return }
            liveDraft = snapshot
            if debounce { try await Task.sleep(for: .milliseconds(120)) }
            guard !Task.isCancelled, ready, expected == generation, pendingDraft else { return }
            try draft.write(snapshot)
            pendingDraft = false
            failedCapture = false
        } catch ProjectError.changed {
            // A subsequent edit scheduled its own checkpoint.
        } catch {
            guard !Task.isCancelled, ready, !failedCapture else { return }
            failedCapture = true
            onError(ProjectError.draft)
        }
    }

    func command(_ command: Command) {
        guard ready else { return }
        view.callAsyncJavaScript("window.tuneStudio.command?.(name)", arguments: ["name": command.rawValue],
                                 in: nil, in: .page, completionHandler: nil)
    }

    func importMIDI(_ data: Data) async throws {
        guard ready, data.count <= 2 * 1024 * 1024 else { throw ProjectError.midi }
        let result = try await view.callAsyncJavaScript("""
            try { return window.tuneStudio.importMidi(base64) === true } catch { return false }
            """, arguments: ["base64": data.base64EncodedString()], contentWorld: .page)
        guard result as? Bool == true else { throw ProjectError.midi }
        await checkpoint()
    }

    func indicateMIDI(_ armed: Bool) {
        view.callAsyncJavaScript("""
            const button = document.getElementById('midi-input');
            button.textContent = armed ? 'MIDI in · On' : 'MIDI in';
            button.setAttribute('aria-pressed', String(armed));
            """, arguments: ["armed": armed], in: nil, in: .defaultClient, completionHandler: nil)
    }

    func noteOn(_ note: Int, velocity: Int, channel: Int) {
        guard ready, (0...127).contains(note), (1...127).contains(velocity), (0..<16).contains(channel) else { return }
        view.callAsyncJavaScript("window.tuneStudio.noteOn?.(note,velocity,channel)",
                                 arguments: ["note": note, "velocity": velocity, "channel": channel],
                                 in: nil, in: .page, completionHandler: nil)
    }

    func stop() {
        if ready { view.evaluateJavaScript("window.tuneStudio.stop()", completionHandler: nil) }
    }

    func close() {
        MIDIInput.shared.stop(self)
        capture?.cancel()
        audioExport.abort()
        stop()
        phase = .closed
        view.configuration.userContentController.removeScriptMessageHandler(forName: "studio")
        view.configuration.userContentController.removeScriptMessageHandler(forName: "studioFile", contentWorld: .defaultClient)
        view.configuration.userContentController.removeScriptMessageHandler(forName: "studioDownload", contentWorld: .page)
        view.configuration.userContentController.removeScriptMessageHandler(forName: "studioAudio", contentWorld: .page)
        view.navigationDelegate = nil
        view.uiDelegate = nil
        view.stopLoading()
        view.removeFromSuperview()
    }

    private func fail(_ error: Error) {
        guard phase != .closed, phase != .failed else { return }
        phase = .failed
        onError(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard ready else { fail(ProjectError.unavailable); return }
        MIDIInput.shared.stop(self)
        capture?.cancel()
        generation += 1
        if pendingDraft, let liveDraft { try? draft.write(liveDraft) }
        pendingDraft = false
        audioExport.abort()
        phase = .opening
        start(baseline)
    }
}

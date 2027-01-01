#if os(macOS)
import AppKit
import UniformTypeIdentifiers
#endif
import Foundation
import WebKit

/// Online tools never navigate the offline editor, use its content controller,
/// or receive its project data. WebKit owns the site login and grant cookies.
@MainActor
final class Make: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    enum Route: String, CaseIterable {
        case create = "/make"
        case clone = "/make#recording"
        case account = "/make?account"

        var url: URL { URL(string: "https://tune.build" + rawValue)! }
    }

    static func allowed(_ url: URL?) -> Bool {
        guard let url else { return false }
        return Route.allCases.contains { $0.url.absoluteString == url.absoluteString }
    }

    // The composer keeps its score in a fragment with history.replaceState.
    // Only use the origin and path after the pinned initial navigation.
    static func isComposer(_ url: URL?) -> Bool {
        guard let url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return false }
        return parts.scheme == "https" && parts.host == "tune.build" && parts.port == nil &&
               parts.user == nil && parts.password == nil && parts.percentEncodedPath == "/make"
    }

    static func midi(_ body: Any) throws -> Data {
        let limit = 2 * 1024 * 1024
        guard let fields = body as? [String: String], fields.count == 2, fields["kind"] == "midi",
              let text = fields["base64"], text.utf8.count <= (limit + 2) / 3 * 4,
              let bytes = Data(base64Encoded: text), (14...limit).contains(bytes.count),
              bytes.starts(with: [77, 84, 104, 100, 0, 0, 0, 6, 0]), bytes[9] <= 1,
              bytes[10] != 0 || bytes[11] != 0 else { throw ProjectError.midi }
        return bytes
    }

    private final class Inbox: NSObject, WKScriptMessageHandlerWithReply {
        weak var make: Make?

        func userContentController(_ controller: WKUserContentController,
                                   didReceive message: WKScriptMessage) async -> (Any?, String?) {
            guard let make, make.active, make.loaded, message.webView === make.view,
                  make.trusted(message.frameInfo) else { return (nil, "Unavailable") }
            do {
                if message.name == "tuneImport" {
                    let bytes = try Make.midi(message.body)
                    return (try await make.receive(bytes), nil)
                }
                guard message.name == "tuneArchive" else { return (nil, "Unavailable") }
                return (try await make.receiveArchive(message.body), nil)
            } catch {
                return (nil, "Unable to open this file.")
            }
        }
    }

    let view: WKWebView
    private(set) var active = false
    private(set) var loaded = false
    private var generation = 0
    private var route = Route.create
    private var receiving = false
    private var download: WKDownload?
    private var temporaryFile: URL?
    private let archive = CloneArchive()
    var onStatus: (String) -> Void = { _ in }
    var onConfirm: (String) async -> Bool = { _ in false }
    var copyPrompt: () -> String = { "Open a four-track MIDI copy in a new Studio document?" }
    var onCopy: (Data) async throws -> Void = { _ in throw ProjectError.unavailable }
    var onSave: (URL) async throws -> Bool = { _ in false }
    var openBrowser: (URL) -> Void = { _ in }
    var busy: Bool { receiving || download != nil || archive.active }

    override init() {
        let config = WKWebViewConfiguration()
#if CHECK
        config.websiteDataStore = .nonPersistent()
#else
        // A dedicated first-party site store supports account job recovery.
        config.websiteDataStore = WKWebsiteDataStore(forIdentifier: UUID(uuidString: "44A3E69F-566B-4193-933A-D5F7D35B09EA")!)
#endif
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.mediaTypesRequiringUserActionForPlayback = .all
        let inbox = Inbox()
        for name in ["tuneImport", "tuneArchive"] {
            config.userContentController.addScriptMessageHandler(inbox, contentWorld: .page, name: name)
        }
        config.userContentController.addUserScript(WKUserScript(source: CloneArchive.picker,
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: """
            if (location.origin === 'https://tune.build' && location.pathname === '/make') {
                const get = id => document.getElementById(id);
                for (const hint of document.querySelectorAll('#openStudio span,#clip-studio + .clip-note')) {
                    hint.textContent = 'Open a four-track MIDI copy in this app. Keep the original project for the full arrangement.';
                }
                // Restore the account in the same tab. Notify the Clone dialog
                // to re-read the account after a same-tab change.
                get('page')?.addEventListener('close', () => {
                    if (get('recording')?.open) window.dispatchEvent(new StorageEvent('storage'));
                });
                document.querySelector('#clip-sign-in a')?.addEventListener('click', event => {
                    event.preventDefault();
                    get('account')?.click();
                });
                // Checkout needs the same browser store on the Stripe return.
                // The native surface only signs in to an existing account.
                const pay = get('pay');
                if (pay) {
                    pay.textContent = 'Continue on tune.build';
                    get('claim')?.addEventListener('submit', event => {
                        event.preventDefault();
                        event.stopImmediatePropagation();
                        location.assign('/make?plan');
                    }, true);
                    pay.type = 'button';
                    pay.onclick = () => location.assign('/make?plan');
                }
            }
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        view = WKWebView(frame: CGRect(x: 0, y: 0, width: 1024, height: 700), configuration: config)
        super.init()
        inbox.make = self
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsLinkPreview = false
        archive.choose = { [weak self] url in
            guard let self, active else { return false }
            return try await onSave(url)
        }
    }

    private func trusted(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && origin.protocol == "https" && origin.host == "tune.build" &&
               (origin.port == 0 || origin.port == 443) && Self.isComposer(view.url)
    }

    private func receive(_ bytes: Data) async throws -> Bool {
        guard !busy else { return false }
        receiving = true
        defer { receiving = false }
        let version = generation
        guard await onConfirm(copyPrompt()), active, loaded, version == generation else { return false }
        // Studio's shared MIDI reader validates the whole file before replacing anything.
        try await onCopy(bytes)
        return true
    }

    private func receiveArchive(_ body: Any) async throws -> Bool {
        guard !receiving, download == nil else { return false }
        if let request = body as? [String: String], request == ["op":"begin"] {
            guard !busy else { return false }
            receiving = true
            defer { receiving = false }
            let version = generation
            guard await onConfirm("Download Clone.zip? The project and stems can use up to 4 GiB of temporary space."),
                  active, loaded, version == generation else { return false }
        }
        return try await archive.receive(body)
    }

    func open(_ target: Route) {
        active = true
        view.setAllMediaPlaybackSuspended(false, completionHandler: nil)
        guard loaded, Self.isComposer(view.url) else {
            route = target
            reload()
            return
        }
        route = target
        // Returning to an unfinished take must not reload its page or abandon a job.
        view.callAsyncJavaScript("""
            const get = id => document.getElementById(id);
            if (destination === 'account' && !get('page')?.open) get('account')?.click();
            if (destination === 'clone' && !get('recording')?.open) get('from-recording')?.click();
            if (destination === 'create' && get('recording')?.open) get('clip-close')?.click();
            """, arguments: ["destination": target == .clone ? "clone" : (target == .account ? "account" : "create")],
            in: nil, in: .defaultClient, completionHandler: nil)
    }

    func reload() {
        guard active, !busy else { return }
        generation += 1
        loaded = false
        onStatus("Opening tune.build…")
        view.load(URLRequest(url: route.url))
    }

#if CHECK
    func fixture(_ html: String) {
        active = true
        view.loadHTMLString(html, baseURL: Route.create.url)
    }
#endif

    func interrupt() {
        view.pauseAllMediaPlayback(completionHandler: nil)
        view.setAllMediaPlaybackSuspended(true, completionHandler: nil)
    }

    func resume() {
        if active { view.setAllMediaPlaybackSuspended(false, completionHandler: nil) }
    }

    func hide() {
        active = false
        generation += 1
        interrupt()
        cancelTransfers()
    }

    func close() {
        hide()
        view.stopLoading()
        view.uiDelegate = nil
        view.navigationDelegate = nil
        for name in ["tuneImport", "tuneArchive"] {
            view.configuration.userContentController.removeScriptMessageHandler(forName: name, contentWorld: .page)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard webView === view, active, let url = action.request.url else { return .cancel }
        if action.shouldPerformDownload, trusted(action.sourceFrame), loaded, !busy,
           url.absoluteString.hasPrefix("blob:https://tune.build/") { return .download }
        if action.targetFrame?.isMainFrame == true, action.request.httpMethod == "GET",
           Self.allowed(url), !busy {
            if loaded && route.url == url { return .cancel }
            return .allow
        }
        guard loaded, trusted(action.sourceFrame) else { return .cancel }
        if url == Route.account.url { open(.account); return .cancel }
        if action.navigationType == .linkActivated || url.absoluteString == "https://tune.build/make?plan" {
            // Pass only known public destinations to the system browser.
            for path in ["/privacy", "/terms", "/docs", "/manage", "/make?plan", "/#library"] {
                let target = URL(string: "https://tune.build" + path)!
                if url == target || (path == "/docs" && url.absoluteString.hasPrefix(target.absoluteString + "#")) {
                    openBrowser(target)
                    return .cancel
                }
            }
        }
        onStatus("Use tune.build in a browser for this link.")
        return .cancel
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard webView === view, response.isForMainFrame, Self.allowed(response.response.url),
              response.response.mimeType == "text/html",
              (response.response as? HTTPURLResponse).map({ $0.statusCode == 200 }) ?? true
        else { failed(); return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard Self.isComposer(webView.url) else { failed(); return }
        loaded = true
        onStatus("")
    }

    private func failed() {
        generation += 1
        loaded = false
        cancelTransfers()
        onStatus("Couldn’t open tune.build. Check your connection and reload.")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed() }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { failed() }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async -> Bool {
        guard active, trusted(frame) else { return false }
        return await onConfirm(String(message.prefix(512)))
    }

#if os(macOS)
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        guard active, trusted(frame), let window = view.window, window.attachedSheet == nil else { return nil }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json, .wav, .mp3] + ["tune-key","tunebuild","flac"].compactMap { UTType(filenameExtension: $0) }
        guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url, url.isFileURL else { return nil }
        return [url]
    }
#endif

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        guard active, !busy, trusted(navigationAction.sourceFrame) else {
            download.cancel(nil)
            return
        }
        self.download = download
        download.delegate = self
    }

    // WebKit streams the blob to a private temporary location. The host never
    // decodes key backups, writes a download to a web-supplied path, or opens it.
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename name: String) async -> URL? {
        let ext = (name as NSString).pathExtension.lowercased()
        let limits: [String: Int64] = ["tune-key":4096, "tunebuild":8<<20, "json":8<<20,
                                      "wav":180<<20, "mid":16<<20, "html":128<<20, "zip":4<<30]
        guard self.download === download, active, Export.validName(name),
              let limit = limits[ext], (1...limit).contains(response.expectedContentLength),
              let directory = try? Self.directory() else {
            cancelTransfers()
            return nil
        }
        let file = directory.appending(path: name)
        temporaryFile = file
        return file
    }

    fileprivate static func directory() throws -> URL {
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                                attributes: [.posixPermissions: 0o700,
                                                             .protectionKey: FileProtectionType.complete])
        return directory
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard self.download === download, let url = temporaryFile else { return }
        temporaryFile = nil
        Task {
            defer {
                try? FileManager.default.removeItem(at: url.deletingLastPathComponent())
                if self.download === download { self.download = nil }
            }
            guard active && self.download === download else { return }
            do { onStatus(try await onSave(url) ? "Saved." : "Save cancelled.") }
            catch { onStatus("Couldn’t save the file. Try again.") }
        }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        guard self.download === download else { return }
        cancelTransfers()
        onStatus("Couldn’t save the file. Try again.")
    }

    private func cancelTransfers() {
        archive.abort()
        let current = download
        download = nil
        current?.cancel(nil)
        if let temporaryFile { try? FileManager.default.removeItem(at: temporaryFile.deletingLastPathComponent()) }
        temporaryFile = nil
    }
}

/// The hosted Clone page calls showSaveFilePicker for its streamed project.
/// Offer only its fixed export, with one acknowledged chunk in flight.
@MainActor
final class CloneArchive {
    static let limit = 4 * 1024 * 1024 * 1024
    static let chunk = 256 * 1024
    static let picker = """
        if (location.origin === 'https://tune.build' && location.pathname === '/make') {
            const send = async message => {
                if (!await window.webkit.messageHandlers.tuneArchive.postMessage(message))
                    throw new DOMException('Cancelled', 'AbortError');
            };
            window.showSaveFilePicker = async ({suggestedName}) => {
                if (suggestedName !== 'Clone.zip' || !navigator.userActivation.isActive)
                    throw new DOMException('Cancelled', 'AbortError');
                return {createWritable: () => new WritableStream({
                    start() { return send({op:'begin'}); },
                    async write(chunk) {
                        if (!(chunk instanceof Uint8Array)) throw TypeError('Expected bytes');
                        for (let i=0; i<chunk.byteLength; i+=262144) {
                            let raw='';
                            const part=chunk.subarray(i,i+262144);
                            for (let j=0; j<part.length; j+=16384)
                                raw+=String.fromCharCode(...part.subarray(j,j+16384));
                            await send({op:'append',base64:btoa(raw)});
                        }
                    },
                    close() { return send({op:'end'}); },
                    abort() { return send({op:'abort'}); }
                })};
            };
        }
        """
    var choose: (URL) async throws -> Bool = { _ in false }
    private var file: URL?
    private var handle: FileHandle?
    private var received = 0
    private var choosing = false
    var active: Bool { file != nil || choosing }

    func receive(_ body: Any) async throws -> Bool {
        do {
            guard let fields = body as? [String: String], !choosing else { throw ProjectError.invalidExport }
            switch fields["op"] {
            case "begin":
                guard !active, fields.count == 1 else { throw ProjectError.invalidExport }
                let url = try Make.directory().appending(path: "Clone.zip")
                file = url
                try Data().write(to: url, options: [.withoutOverwriting, .completeFileProtection])
                handle = try FileHandle(forUpdating: url)
                received = 0
            case "append":
                guard let handle, fields.count == 2, let text = fields["base64"],
                      text.utf8.count <= (Self.chunk + 2) / 3 * 4,
                      let chunk = Data(base64Encoded: text), (1...Self.chunk).contains(chunk.count),
                      received + chunk.count <= Self.limit else { throw ProjectError.invalidExport }
                try handle.write(contentsOf: chunk)
                received += chunk.count
            case "end":
                guard let file, let handle, fields.count == 1, received >= 52 else { throw ProjectError.invalidExport }
                try handle.seek(toOffset: 0)
                guard try handle.read(upToCount: 4) == Data([80, 75, 3, 4]) else { throw ProjectError.invalidExport }
                // The server writes an end-of-central-directory record with no comment.
                try handle.seek(toOffset: UInt64(received - 22))
                guard try handle.read(upToCount: 4) == Data([80, 75, 5, 6]) else { throw ProjectError.invalidExport }
                try handle.close()
                self.handle = nil
                self.file = nil
                choosing = true
                defer {
                    choosing = false
                    try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
                }
                return try await choose(file)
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
        try? handle?.close()
        handle = nil
        if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        file = nil
    }
}

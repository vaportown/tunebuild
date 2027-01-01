import WebKit

extension Check {
    /// The fixture uses a synthetic main document at the production origin.
    /// No network requests, login, paid work, or operator files are involved.
    static func checkMake(_ editor: Editor) async throws {
        for invalid in ["http://tune.build/make", "https://tune.build.example/make", "https://tune.build:8443/make",
                        "https://test@tune.build/make", "https://tune.build/other", "file:///make"] {
            try expect(!Make.allowed(URL(string: invalid)) && !Make.isComposer(URL(string: invalid)), "Hosted origin")
        }
        try expect(Make.Route.allCases.allSatisfy { Make.allowed($0.url) }, "Missing make route")
        try expect(!Make.allowed(URL(string: "https://tune.build/make?other")), "Unknown route")
        let midi = Data([77,84,104,100,0,0,0,6,0,0,0,1,1,224,
                         77,84,114,107,0,0,0,12,0,144,64,100,120,128,64,0,0,255,47,0])
        let value = midi.base64EncodedString()
        let long = Data(repeating: 0, count: 2 * 1024 * 1024 + 1).base64EncodedString()
        for bad in [["kind":"audio","base64":value], ["kind":"midi","base64":value,"path":"Test.mid"],
                    ["kind":"midi","base64":"bad"], ["kind":"midi","base64":long]] {
            try expect((try? Make.midi(bad)) == nil, "Rejected file envelope")
        }
        let isolated = try await editor.view.callAsyncJavaScript("""
            return !!document.getElementById('create') && !!document.getElementById('clone')
                && !window.webkit.messageHandlers.tuneImport && !window.webkit.messageHandlers.tuneArchive;
            """, contentWorld: .page)
        try expect(isolated as? Bool == true, "Offline editor isolation")
#if os(macOS)
        let make = MakeWindow.shared.make
#else
        let page = MakeMobile()
        page.loadViewIfNeeded()
        let make = page.make
#endif
        defer { make.close() }
        let before = try await editor.snapshot()
        var status = ""
        make.onStatus = { status = $0 }
        make.fixture("""
            <!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'">
            <title>Fixture</title><button id="from-recording">Clone</button><button id="account">Account</button>
            <dialog id="recording"></dialog><dialog id="page"></dialog>
            """)
        let timeout = ContinuousClock.now + .seconds(10)
        while !make.loaded {
            guard ContinuousClock.now < timeout, status.isEmpty else { throw Failure.failed("Hosted fixture startup") }
            try await Task.sleep(for: .milliseconds(30))
        }
        let address = try await make.view.callAsyncJavaScript("""
            if (window.tuneStudio || window.webkit.messageHandlers.studioDownload ||
                window.webkit.messageHandlers.studio || window.webkit.messageHandlers.studioFile) return false;
            document.getElementById('from-recording').onclick=()=>document.getElementById('recording').showModal();
            document.getElementById('account').onclick=()=>document.getElementById('page').showModal();
            history.replaceState(null, '', '/make#score');
            return location.origin === 'https://tune.build' && typeof window.showSaveFilePicker === 'function';
            """, contentWorld: .page)
        try expect(address as? Bool == true, "Online and offline handlers mixed")
        make.open(.clone)
        make.open(.account)
        let routed = try await make.view.callAsyncJavaScript("""
            return ['recording', 'page'].every(id => document.getElementById(id).open);
            """, contentWorld: .page)
        try expect(routed as? Bool == true, "Open Clone and Account")
        var allow = false
        var imported: Project?
        var approvals = 0
        make.onConfirm = { _ in approvals += 1; return allow }
        make.onCopy = { bytes in
            try expect(bytes == midi, "Altered MIDI transfer")
#if os(macOS)
            let document = try await MakeWindow.importCopy(bytes)
            defer { document.close() }
            try expect(document.fileURL == nil && document.isDocumentEdited, "Saved over a document")
            imported = try await document.editor?.snapshot()
#else
            guard let controller = editor.view.window?.rootViewController as? StudioController else {
                throw Failure.failed("Studio scene")
            }
            try await controller.importCopy(bytes)
            imported = try await editor.snapshot()
#endif
        }
        let script = try sender()
        func send() async throws -> String {
            (try await make.view.callAsyncJavaScript(script, arguments: ["payload": value], contentWorld: .page)
                as? String) ?? "Missing response"
        }
        try expect(try await send().contains("cancelled") && approvals == 1 && imported == nil, "Refuse MIDI copy")
        try expect(try await editor.snapshot() == before, "Refused copy changed Studio")
        allow = true
        try expect(try await send().contains("open in Studio") && approvals == 2, "Confirm MIDI copy")
        try expect(imported != nil && imported != before, "Incomplete MIDI transfer")
#if os(macOS)
        try expect(try await editor.snapshot() == before, "Copy replaced original")
#else
        try await editor.newProject()
#endif
        try await checkWebDownloads(make)
        make.hide()
        try expect(try await send().contains("could not open") && approvals == 2, "Hidden page imported a copy")
        make.webViewWebContentProcessDidTerminate(make.view)
        try expect(!make.loaded && !make.busy && !status.isEmpty, "Hosted interruption")
    }

    private static func sender() throws -> String {
        var source = """
            async function editMidi(load,report) {
                try {
                    const bytes=await load();
                    const result=await window.webkit.messageHandlers.tuneImport.postMessage({
                        kind:'midi', base64:btoa(String.fromCharCode(...bytes))
                    });
                    report(result ? 'open in Studio' : 'cancelled');
                } catch { report('could not open'); }
            }
            """
        if let url = Bundle.main.url(forResource: "StudioOpen", withExtension: "txt") {
            let site = try String(contentsOf: url, encoding: .utf8)
            if !site.isEmpty {
                source = "const track=()=>{},inviteSlot='synthetic';\n" +
                    site.components(separatedBy: "\n").filter { !$0.hasPrefix("import ") }.joined(separator: "\n")
                        .replacingOccurrences(of: "export function ", with: "function ")
            }
        }
        return source + """

            let response;
            await editMidi(() => Uint8Array.from(atob(payload), c=>c.charCodeAt(0)), text => response=text);
            return response;
            """
    }

    private static func checkWebDownloads(_ make: Make) async throws {
        var saved: [URL] = []
        make.onConfirm = { _ in false }
        let refused = try await make.view.callAsyncJavaScript("""
            return !(await window.webkit.messageHandlers.tuneArchive.postMessage({op:'begin'}));
            """, contentWorld: .page)
        try expect(refused as? Bool == true && !make.busy, "Cancelled archive")
        make.onConfirm = { _ in true }
        make.onSave = { file in
            try expect(FileManager.default.fileExists(atPath: file.path), "Missing hosted download")
            saved.append(file)
            return true
        }
        let result = try await make.view.callAsyncJavaScript("""
            const send = message => window.webkit.messageHandlers.tuneArchive.postMessage(message);
            if (!await send({op:'begin'})) return false;
            try { await send({op:'end'}); return false; } catch {}
            if (!await send({op:'begin'}) || !await send({op:'abort'})) return false;
            const data=new Uint8Array(58);
            data.set([80,75,3,4],0);
            data.set([80,75,5,6],data.length-22);
            return await send({op:'begin'}) &&
                await send({op:'append',base64:btoa(String.fromCharCode(...data))}) && await send({op:'end'});
            """, contentWorld: .page)
        try expect(result as? Bool == true && saved.first?.lastPathComponent == "Clone.zip", "Project ZIP transfer")
        try expect(!FileManager.default.fileExists(atPath: saved[0].path), "Temporary archive leaked")
        _ = try await make.view.callAsyncJavaScript("""
            const link=document.createElement('a');
            link.href=URL.createObjectURL(new Blob(['synthetic']));
            link.download='Fixture.mid';
            link.click();
            """, contentWorld: .page)
        let timeout = ContinuousClock.now + .seconds(5)
        while saved.count == 1 || make.busy {
            guard ContinuousClock.now < timeout else { throw Failure.failed("WebKit blob download timeout") }
            try await Task.sleep(for: .milliseconds(30))
        }
        try expect(saved.last?.lastPathComponent == "Fixture.mid", "Hosted file picker")
        try expect(!FileManager.default.fileExists(atPath: saved[1].path), "Temporary blob leaked")
    }
}

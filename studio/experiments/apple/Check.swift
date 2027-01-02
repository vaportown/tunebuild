import WebKit
import CoreMIDI
#if os(iOS)
import AVFAudio
#endif

#if os(macOS)
import AppKit

@main
@MainActor
struct MacCheck {
    static func main() { Check.main() }
}
#endif
@MainActor
struct Check {
    enum Failure: Error { case failed(String) }

    static func expect(_ condition: Bool, _ label: String) throws {
        if !condition { throw Failure.failed(label) }
    }

    static func ready(_ editor: Editor) async throws {
        var loadError: Error?
        let previous = editor.onError
        defer { editor.onError = previous }
        editor.onError = { loadError = $0 }
        let timeout = ContinuousClock.now + .seconds(20)
        while !editor.ready {
            if let loadError { throw loadError }
            guard ContinuousClock.now < timeout else { throw Failure.failed("Startup timeout") }
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    static func checkFiles(at url: URL) throws {
        for bytes in [Data(), Data("[]".utf8), Data("{".utf8), Data(#"{"version":1,"key":"fixture"}"#.utf8),
                      Data(repeating: 32, count: Project.limit + 1)] {
            try bytes.write(to: url)
            try expect((try? Project(reading: url)) == nil, "Rejected broken or oversized projects")
        }
        try FileManager.default.removeItem(at: url)
        let oversized = Data("VST3".utf8) + Data(repeating: 0, count: 1024 * 1024 - 3)
        let patch = ["name": "Test.vstpreset", "base64": oversized.base64EncodedString()]
        try expect((try? Export(patch)) == nil, "Oversized patch")
        let badFile = ["name": "Test.texel.json", "base64": Data(#"{"version":1}"#.utf8).base64EncodedString()]
        try expect((try? Export(badFile)) == nil, "A project cannot be saved as a Texel instrument")
    }

    static func checkDownloads(_ editor: Editor) async throws {
        let previous = editor.onDownload
        let previousAction = editor.onAction
        defer {
            editor.onDownload = previous
            editor.onAction = previousAction
        }
        var actions: [Editor.Action] = []
        editor.onAction = { actions.append($0) }
        _ = try await editor.view.callAsyncJavaScript("""
            for(const action of ['new','open','save','create','clone']) {
                document.getElementById(action).click();
                window.webkit.messageHandlers.studio.postMessage(action);
            }
            """, contentWorld: .page)
        try expect(actions.isEmpty, "Untrusted document commands")
        _ = try await editor.view.callAsyncJavaScript("""
            for(const action of ['new','open','save']) window.webkit.messageHandlers.studioFile.postMessage(action);
            """, contentWorld: .defaultClient)
        try expect(actions == [.new,.open,.save], "Native document commands")
        var names: [String] = []
        var preset: Data?
        let oldAudio = editor.audioExport.choose
        defer { editor.audioExport.choose = oldAudio }
        editor.audioExport.choose = { url in
            names.append(url.lastPathComponent)
            return true
        }
        editor.onDownload = { file in
            names.append(file.name)
            if file.name.hasSuffix(".vstpreset") { preset = file.bytes }
            return file.name != "Cancel.mid"
        }
        let passed = try await editor.view.callAsyncJavaScript("""
            const send=(name, bytes)=>window.webkit.messageHandlers.studioDownload.postMessage({name, base64:btoa(bytes)});
            const midi='MThd'.padEnd(14);
            const patch='VST3'.padEnd(48);
            for(const [name,bytes] of [['../Test.mid',midi],['app.js',midi],['test.mid',patch]]) {
              try { await send(name,bytes); return false; } catch {}
            }
            return window.tuneNative && !window.webkit.messageHandlers.studioFile &&
              await send('Test.wav','RIFF0000WAVE'.padEnd(44)) &&
              await send('Test.mid',midi) && await send('Patch.vstpreset',patch) &&
              await send('Song.tune.json',String.fromCharCode(...new TextEncoder().encode(JSON.stringify(tuneStudio.snapshot())))) &&
              !(await send('Cancel.mid',midi));
            """, contentWorld: .page)
        try expect(passed as? Bool == true, "Export response")
        try expect(names == ["Test.wav", "Test.mid", "Patch.vstpreset", "Song.tune.json", "Cancel.mid"], "Export filter")
        names.removeAll()
        preset = nil
        let exported = try await editor.view.callAsyncJavaScript("""
            const get=id=>document.getElementById(id);
            await get('midi').onclick();
            await get('wav').onclick();
            const choice=get('instrument-choice');
            const texel=!!choice.querySelector('option[value=texel]');
            if (texel) {
                choice.value='texel';
                choice.dispatchEvent(new Event('change'));
                await get('preset').onclick();
            }
            if (get('error').textContent) throw Error(get('error').textContent);
            return texel;
            """, contentWorld: .page)
        let extensions = names.map { ($0 as NSString).pathExtension }
        try expect(extensions == (exported as? Bool == true ? ["mid", "wav", "vstpreset"] : ["mid", "wav"]),
                   "Studio exports")
        if exported as? Bool == true {
            guard let legacy = preset else { throw Failure.failed("Missing Texel preset") }
            let imported = try await editor.view.callAsyncJavaScript("""
                const input=document.getElementById('patch-file');
                async function load(name,data,type) {
                    const files=new DataTransfer();
                    files.items.add(new File([data],name,{type}));
                    input.files=files.files;
                    const current=()=>window.tuneStudio.snapshot().tracks[0].patch;
                    const before=current()?.name;
                    input.dispatchEvent(new Event('change'));
                    const end=Date.now()+5000;
                    while (current()?.name===before) {
                        const error=document.getElementById('error').textContent;
                        if (error || Date.now()>=end) throw Error(error || 'Missing patch');
                        await new Promise(resolve=>setTimeout(resolve,20));
                    }
                    return current();
                }
                const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
                const patch=await load('Test.vstpreset',bytes,'application/octet-stream');
                if (!patch || !input.accept.includes('application/json')) return false;
                patch.name='Studio JSON test';
                const result=await load('Test.texel.json',JSON.stringify(patch),'application/json');
                return result?.name===patch.name;
                """, arguments: ["base64": legacy.base64EncodedString()], contentWorld: .page)
            try expect(imported as? Bool == true, "Texel JSON patch import")
            let mapped = try await editor.view.callAsyncJavaScript("""
                const get=id=>document.getElementById(id);
                await get('build-instrument').onclick();
                const maker=document.querySelector('texel-maker').shadowRoot;
                const field=id=>maker.getElementById(id);
                const ready=async()=>{
                    const end=Date.now()+20000;
                    while (!field('cancel').hidden && Date.now()<end)
                        await new Promise(resolve=>setTimeout(resolve,30));
                    if (field('notice').hasAttribute('data-error') || field('apply').disabled)
                        throw Error(field('notice').textContent || 'Instrument unavailable');
                };
                await ready();
                field('mode').value='grains';
                field('mode').dispatchEvent(new Event('change'));
                await ready();
                field('output').value='json';
                await field('save').onclick();
                await ready();
                await field('mix').onclick();
                await ready();
                if (field('players').childElementCount!==2) return false;
                field('apply').click();
                if (tuneStudio.snapshot().tracks[0].bank?.mode!=='grains') return false;
                await get('preset').onclick();
                if (get('error').textContent) throw Error(get('error').textContent);
                get('undo').click();
                return tuneStudio.snapshot().tracks[0].patch?.name==='Studio JSON test';
                """, contentWorld: .page)
            try expect(mapped as? Bool == true && names.suffix(2).first?.hasSuffix(".texel.json") == true &&
                       names.last?.hasSuffix(".vstpreset") == true, "Texel builder, comparison, and undo")
            guard let large = names.last, let data = preset, data.count > 1024 * 1024 else {
                throw Failure.failed("Missing full instrument")
            }
            var damaged = data
            damaged[52] ^= 1
            let invalid = ["name": large, "base64": damaged.base64EncodedString()]
            try expect((try? Export(invalid)) == nil, "Rejected a damaged instrument length")
        }
        try await editor.newProject()
    }

    static func testAudioStream() async throws {
        let writer = AudioExport()
        let size = 16 * 1024 * 1024 + 44
        var destination: URL?
        writer.choose = { url in
            destination = url
            try expect(try url.resourceValues(forKeys: [.fileSizeKey]).fileSize == size, "Streaming WAV length")
            return true
        }
        let start: [String: Any] = ["op": "begin", "name": "Render.wav", "size": size]
        for bad: [String: Any] in [
            ["op": "begin", "name": "../Render.wav", "size": 44],
            ["op": "begin", "name": "Too long.wav", "size": AudioExport.limit + 1],
            ["op": "append", "base64": "AAAA"]
        ] {
            try expect((try? await writer.receive(bad)) == nil, "Invalid WAV request")
        }
        _ = try await writer.receive(start)
        try expect((try? await writer.receive(["op": "end"])) == nil && !writer.active, "Incomplete WAV")
        _ = try await writer.receive(start)
        _ = try await writer.receive(["op": "abort"])
        try expect(!writer.active, "Aborted WAV")
        _ = try await writer.receive(start)
        var header = Data("RIFF".utf8)
        withUnsafeBytes(of: UInt32(size - 8).littleEndian) { header.append(contentsOf: $0) }
        header.append(contentsOf: "WAVE".utf8)
        header.append(Data(repeating: 0, count: 32))
        _ = try await writer.receive(["op": "append", "base64": header.base64EncodedString()])
        let chunk = Data(repeating: 0, count: AudioExport.chunk).base64EncodedString()
        for _ in 0..<64 { _ = try await writer.receive(["op": "append", "base64": chunk]) }
        try expect(try await writer.receive(["op": "end"]), "WAV picker")
        guard let destination else { throw Failure.failed("Missing WAV file") }
        try expect(!FileManager.default.fileExists(atPath: destination.path), "WAV cleanup")
    }

    static func recover(_ editor: Editor, _ expected: Project) async throws {
        await editor.checkpoint()
        try expect(editor.draft.exists, "Checkpoint file is missing")
        try expect(try Project(reading: editor.draft.url) == expected, "Recovery checkpoint")
        editor.webViewWebContentProcessDidTerminate(editor.view)
        try await ready(editor)
        try expect(try await editor.snapshot() == expected, "Recovered process")
        let dirty = try await editor.view.callAsyncJavaScript("return window.tuneStudio.dirty()", contentWorld: .page)
        try expect(dirty as? Bool == true, "Recovery marked draft saved")
    }

    static func arrangement(_ editor: Editor) async throws {
        var events = MIDIEventList()
        events.protocol = ._1_0
        events.numPackets = 1
        events.packet.wordCount = 3
        events.packet.words.0 = 0x2092_4364
        events.packet.words.1 = 0x2092_4300
        events.packet.words.2 = 0x2082_4364
        let notes = MIDIInput.notes(&events)
        try expect(notes == [.init(pitch: 67, velocity: 100, channel: 2)], "MIDI note filtering")
        let smf = Data([77,84,104,100,0,0,0,6,0,0,0,1,1,224,
                        77,84,114,107,0,0,0,26,0,255,6,4,80,97,114,116,0,255,5,2,104,105,
                        0,144,64,100,120,128,64,0,0,255,47,0])
        try await editor.importMIDI(smf)
        let imported = try await editor.snapshot()
        let timedText = try await editor.view.callAsyncJavaScript("""
            const p=window.tuneStudio.snapshot();
            return p.version===3 && p.sections[0].text==='Part' && p.lyrics[0].text==='hi' &&
              p.lyrics[0].track===0 && p.lyrics[0].tick===0;
            """, contentWorld: .page)
        try expect(timedText as? Bool == true, "Timed MIDI text")
        do {
            try await editor.importMIDI(Data("MThd".utf8))
            throw Failure.failed("Accepted truncated MIDI")
        } catch ProjectError.midi {}
        try expect(try await editor.snapshot() == imported, "Bad MIDI replaced the document")
        try await editor.newProject()
        editor.command(.insertBar)
        let blank = try await editor.snapshot()
        editor.noteOn(notes[0].pitch, velocity: notes[0].velocity, channel: notes[0].channel)
        let entered = try await editor.snapshot()
        try expect(entered != blank, "Step input")
        editor.command(.undo)
        try expect(try await editor.snapshot() == blank, "Undo step input")
        editor.command(.redo)
        try expect(try await editor.snapshot() == entered, "Redo step input")
        let bars = try await editor.view.callAsyncJavaScript("""
            const p=window.tuneStudio.snapshot();
            return p.version===3 && p.bars===2 && p.tracks.every(t=>Array.isArray(t.events)) &&
              p.tracks[0].events.some(n=>n.pitch===67 && n.velocity===100 && n.start===p.ppq*4);
            """, contentWorld: .page)
        try expect(bars as? Bool == true, "Two-bar layout")
        editor.command(.previousBar)
    }

    static func exercise(_ one: Editor) async throws -> Project {
        try await checkMake(one)
        try await testAudioStream()
        try await checkAudio(one)
        try await checkDownloads(one)
        let original = try await one.snapshot()
        try await arrangement(one)
        let before = one.revision
        let next = try await one.view.callAsyncJavaScript("""
            const p=structuredClone(window.tuneStudio.snapshot());
            if(p.tracks.length!==4) return false;
            p.tracks[0].events[0].pitch=61;
            if(!window.tuneStudio.load(p)) return false;
            const title=document.getElementById('title');
            title.value="Test '</script>'";
            title.dispatchEvent(new Event('change'));
            return document.getElementById('storage').classList.contains('unsaved');
            """, contentWorld: .page)
        try expect(next as? Bool == true, "Edited project")
        let edited = try await one.snapshot()
        try expect(edited != original && one.revision > before, "Dirty state")
        do {
            try await one.load(Project(data: Data(#"{"version":999}"#.utf8)))
            throw Failure.failed("Accepted unsupported version")
        } catch ProjectError.invalid {}
        try expect(try await one.snapshot() == edited, "Rejected edit kept the document")
        try await recover(one, edited)
        let reopened = Draft()
        try reopened.write(edited)
        let cold = Editor()
        cold.draft = reopened
        cold.start()
        try await ready(cold)
        try expect(try await cold.snapshot() == edited, "Relaunch recovery")
        cold.close()
        reopened.remove()
        try reopened.write(Project(data: Data(#"{"version":999}"#.utf8)))
        let fallback = Editor()
        var savedCopy: URL?
        fallback.draft = reopened
        fallback.onUnreadableDraft = { savedCopy = $0 }
        fallback.start()
        try await ready(fallback)
        guard let savedCopy else { throw Failure.failed("Unrecognized draft was not preserved") }
        try expect(try Project(reading: savedCopy).text.contains("999") && !reopened.exists, "Invalid draft recovery")
        try FileManager.default.removeItem(at: savedCopy)
        fallback.close()
        one.stop()
        return edited
    }

    static func expectSaved(_ editor: Editor) async throws {
        let clean = try await editor.view.callAsyncJavaScript("""
            return !document.getElementById('storage').classList.contains('unsaved');
            """, contentWorld: .page)
        try expect(clean as? Bool == true, "Saved indicator")
    }

    // Exercise the Studio player and worker. Disconnect both channels before playback.
    static func checkAudio(_ editor: Editor) async throws {
        for id in ["play", "audition"] {
            let result = try await editor.view.callAsyncJavaScript("""
                const source=AudioBufferSourceNode.prototype, start=source.start;
                let captured;
                source.start=function(...args) {
                  this.disconnect();
                  const b=this.buffer;
                  captured=b?.sampleRate===44100 && b.numberOfChannels===2 && b.length>0 &&
                    [0,1].every(i=>b.getChannelData(i).every(Number.isFinite) && b.getChannelData(i).some(x=>x!==0));
                  return start.apply(this,args);
                };
                try {
                  const button=document.getElementById(id);
                  if(!button || button.disabled) return 'Unavailable';
                  button.click();
                  const error=document.getElementById('error');
                  const end=Date.now()+10000;
                  while(captured==null && !error.textContent && Date.now()<end)
                    await new Promise(resolve=>setTimeout(resolve,30));
                  return captured===true?'Passed':(error.textContent || document.getElementById('sound').textContent);
                } finally { source.start=start; window.tuneStudio.stop(); }
                """, arguments: ["id": id], contentWorld: .page)
            let message = result as? String ?? "No audio"
            try expect(message == "Passed", "\(id) returned \(message)")
        }
    }

#if os(macOS)
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.prohibited)
        Task {
            do {
                try await run()
                print("Passed online isolation, Studio transfers, MIDI, two bars, stereo playback, audition, streamed WAV, isolated windows, recovery, save, reopen, conflict, revert refusal, copy, save retry, invalid input, and close.")
                exit(0)
            } catch {
                print("Apple host check failed.", error)
                exit(1)
            }
        }
        Task {
            try? await Task.sleep(for: .seconds(60))
            print("The editor did not finish its checks in 60 seconds.")
            exit(1)
        }
        app.run()
    }

    static func open(_ doc: TuneDocument) async throws -> Editor {
        doc.makeWindowControllers()
        guard let editor = doc.editor else { throw Failure.failed("Missing editor") }
        try await ready(editor)
        return editor
    }

    static func save(_ document: TuneDocument, to url: URL, as operation: NSDocument.SaveOperationType) async throws {
        try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
            document.save(to: url, ofType: "public.json", for: operation) { error in
                if let error { done.resume(throwing: error) }
                else { done.resume() }
            }
        }
    }

    static func run() async throws {
        defer { try? FileManager.default.removeItem(at: Draft.root) }
        let directory = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appending(path: "Session.tune.json")
        try checkFiles(at: url)
        for ext in ["texel.json", "txl", "txl1", "txl2", "vstpreset"] {
            try expect(TuneDocument.acceptsPatch(directory.appending(path: "Sample.\(ext)")), "Texel patch filter")
        }
        try expect(!TuneDocument.acceptsPatch(url), "Studio project passed the Texel filter")
        try expect(TuneDocument.acceptsSound(directory.appending(path: "Note.WAV")), "WAV input")
        try expect(!TuneDocument.acceptsSound(url), "Studio project passed the sound filter")
        let controller = NSDocumentController.shared
        let type = "public.json"
        try expect(controller.defaultType == type, "Default document type")
        guard let a = try controller.makeUntitledDocument(ofType: type) as? TuneDocument,
              let b = try controller.makeUntitledDocument(ofType: type) as? TuneDocument else {
            throw Failure.failed("Missing project type")
        }
        let one = try await open(a)
        let two = try await open(b)
        let original = try await two.snapshot()
        let edited = try await exercise(one)
        try expect(a.isDocumentEdited && !b.isDocumentEdited, "Edited window")
        try expect(try await two.snapshot() == original, "Window isolation")
        try await save(a, to: url, as: .saveAsOperation)
        try expect(!one.draft.exists, "A saved file retained its recovery draft")
        try expect(try Project(reading: url) == edited && !a.isDocumentEdited, "Saved project")
        try expect(try controller.typeForContents(of: url) == type, "Project extension")
        try await expectSaved(one)
        a.close()
        try expect(!one.ready && two.ready, "Closed view")
        guard let reopened = try controller.makeDocument(withContentsOf: url, ofType: type) as? TuneDocument
        else { throw Failure.failed("Reopened type") }
        let three = try await open(reopened)
        try expect(try await three.snapshot() == edited, "Round trip")
        _ = try await three.view.callAsyncJavaScript("""
            const field=document.getElementById('title');
            field.focus();
            field.value="Keep this edit";
            field.dispatchEvent(new Event("input"));
            """, contentWorld: .page)
        let pending = try await three.snapshot()
        try expect(pending != edited && reopened.isDocumentEdited, "Edit after reopening")
        do {
            try reopened.revert(toContentsOf: url, ofType: type)
            throw Failure.failed("Revert reported success without replacing the live editor")
        } catch ProjectError.reopen {}
        do {
            try reopened.read(from: url, ofType: type)
            throw Failure.failed("A live document accepted a second initial read")
        } catch ProjectError.reopen {}
        try expect(try await three.snapshot() == pending, "Revert lost the live edit")
        try expect(reopened.isDocumentEdited, "Revert cleared the change count with the live edit intact")
        let copy = directory.appending(path: "Copy.tune.json")
        try await save(reopened, to: copy, as: .saveToOperation)
        try expect(try Project(reading: copy) == pending, "Save a copy")
        try expect(try Project(reading: url) == edited && reopened.isDocumentEdited, "Copy replaced original")
        let dirty = try await three.view.callAsyncJavaScript("""
            return document.getElementById('storage').classList.contains('unsaved');
            """, contentWorld: .page)
        try expect(dirty as? Bool == true, "Save a copy cleared the unsaved indicator")
        var refusedWrite = false
        do { try await save(reopened, to: copy.appending(path: "child.tune.json"), as: .saveAsOperation) }
        catch { refusedWrite = true }
        try expect(refusedWrite && reopened.isDocumentEdited && reopened.fileURL == url, "Failed save changed document")
        try await save(reopened, to: url, as: .saveOperation)
        try expect(try Project(reading: url) == pending && !reopened.isDocumentEdited, "Save after a refused revert")
        try await expectSaved(three)
        try Data(original.text.utf8).write(to: url, options: .atomic)
        do {
            try await save(reopened, to: url, as: .saveOperation)
            throw Failure.failed("Overwrote an external edit")
        } catch ProjectError.conflict {}
        try expect(try Project(reading: url) == original, "External edit changed")
        try await save(reopened, to: directory.appending(path: "Recovered.tune.json"), as: .saveAsOperation)
        reopened.close()
        b.close()
    }
#else
    static func checkInterruption(_ editor: Editor) async throws {
        let playing = try await editor.view.callAsyncJavaScript("""
            const source=AudioBufferSourceNode.prototype, start=source.start;
            source.start=function(...args) { this.disconnect(); return start.apply(this,args); };
            window.restoreSource=()=>{source.start=start; delete window.restoreSource;};
            window.tuneStudio.command('play');
            return document.getElementById('play').classList.contains('playing');
            """, contentWorld: .page)
        try expect(playing as? Bool == true, "Playback before interruption")
        NotificationCenter.default.post(name: AVAudioSession.interruptionNotification, object: AVAudioSession.sharedInstance(),
            userInfo: [AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.began.rawValue])
        await Task.yield()
        let stopped = try await editor.view.callAsyncJavaScript("""
            const end=Date.now()+2000;
            const playing=()=>document.getElementById('play').classList.contains('playing');
            while (playing() && Date.now()<end) await new Promise(resolve=>setTimeout(resolve,30));
            const stopped=!playing();
            window.tuneStudio.stop();
            window.restoreSource();
            return stopped;
            """, contentWorld: .page)
        try expect(stopped as? Bool == true, "Interruption did not stop transport")
    }

    static func run(_ editor: Editor) async {
        let directory = FileManager.default.temporaryDirectory
        let url = directory.appending(path: "Session.tune.json")
        defer { try? FileManager.default.removeItem(at: url) }
        let status: String
        var step = "file boundaries"
        do {
            try checkFiles(at: url)
            step = "WebKit startup"
            try await ready(editor)
            step = "audio session interruption"
            try await checkInterruption(editor)
            let original = try await editor.snapshot()
            step = "playback, MIDI, and draft recovery"
            let edited = try await exercise(editor)
            step = "initial file write"
            try Export(project: original).bytes.write(to: url, options: .atomic)
            try expect(try Project(reading: url) == original, "Replaced temporary file")
            step = "Files open"
            let opened = try await FilesProject.open(url)
            step = "Files save"
            _ = try await opened.save(edited)
            step = "Files conflict"
            do {
                _ = try await opened.save(original)
                throw Failure.failed("A second scene overwrote an external edit")
            } catch ProjectError.conflict {}
            editor.saved(edited)
            try expect(!editor.draft.exists, "A saved scene retained its draft")
            try await expectSaved(editor)
            step = "new project"
            try await editor.newProject()
            try expect(try await editor.snapshot() == original, "New project")
            step = "reread project bytes"
            let reloaded = try Project(reading: url)
            step = "apply saved project to renderer"
            try await editor.load(reloaded)
            try expect(try await editor.snapshot() == edited, "Round trip")
            step = "restore original"
            try await editor.load(original)
            status = "Passed"
        } catch { status = "Failed during \(step) (\(error))" }
        try? Data(status.utf8).write(to: directory.appending(path: "verified"), options: .atomic)
    }
#endif
}

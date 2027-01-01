# Run Studio on a Mac or in the iOS Simulator

Package the [Blood editor](../blood/README.md), Web Audio player, and optional Texel engine in a local Swift 6 app. Start with the self-contained HTML from [demo.mjs](../blood/demo.mjs) and an Xcode installation with the macOS and iOS Simulator SDKs. Run these commands from the Studio package root.

```sh
out=$(mktemp -d)
html=experiments/blood/build/Studio.html
bash experiments/apple/build.sh previews "$html" "$out"
```

The command checks that both apps embed the same HTML and validates their property lists. It creates `$out/TuneBuild.app` for macOS 14 or later and `$out/Simulator/TuneBuild.app` for iOS Simulator 17 or later. Use `mac` or `simulator` instead of `previews` to build one target. The apps use the host CPU architecture. Set `DEVELOPER_DIR` if Xcode is outside `/Applications/Xcode.app`. Both previews use a local ad hoc signature that covers the executable and the embedded editor.

## Create, edit, and clone

Studio opens offline. Choose **Create or edit** to describe a song or reopen a song from the online editor. Choose **Clone** to work from a recording. These buttons open [tune.build](https://tune.build/make) in a separate web view. Online tools require a connection. The site controls account eligibility, file limits, credits, and consent before processing.

For an account, choose **Account** and select your `.tune-key` backup in the file picker. The app has its own web storage, separate from Safari. Use **Back up page key** in the browser that owns the page if you need the file. Keep the backup private. Sign out from **Account**. For checkout, continue in your default browser, save the key there, and open that file in the app.

To bring a song back, choose **Download** and **Edit in Studio**, or **Edit in Studio** beside a completed clone. Confirm the MIDI copy to open the piano roll. Mac opens another window. On iOS, save any unsaved edits before confirming replacement. The original online arrangement stays in the web editor. Save the online project separately to keep lyrics, arrangement instructions, and sounds outside the MIDI file. If a direct copy is unavailable, download the MIDI and use **Import MIDI** in Studio.

Use **Back to Studio** on Mac or **Studio** on iOS to return without importing. Reopening the online view keeps its page while the app is running. A reload or WebKit process restart can lose unsaved online work. A returning account can reopen **Clone** to check a pending job while it remains available. Save completed downloads before they expire. A Clone ZIP can require up to 4 GiB of temporary space and room for the saved copy. Cancelling a file transfer leaves the server job alone.

The online view accepts top-level navigation to the composer, Clone, and Account on `https://tune.build`. The offline document has a separate WebKit data store, message handlers, and navigation policy. The online view receives no local Studio document, project path, or draft. The page manages the login. A confirmed MIDI transfer carries up to 2 MiB of bytes into the local parser. WebKit manages selected inputs and blob downloads, including key backups. The ZIP writer accepts one fixed filename and at most 256 KiB per chunk.

## Edit and save

Choose **Play** to start audio. Connect a keyboard before selecting **MIDI in**. One armed window accepts MIDI note starts from the connected inputs. The piano roll records the attack velocity and advances the cursor one grid interval. Use the note edge to set the release. To connect a new source, toggle input off and on.

In a build with Texel, select **Texel** on a track and choose **Load patch**. Open a `.texel.json` download from Texel, a `.txl`, `.txl1`, or `.txl2` component, or a `.vstpreset` up to 1 MiB. The Mac picker requires the full `.texel.json` suffix for JSON patches. Choose **Save patch** to export a VST3 preset.

| Mac and iOS keyboard shortcuts | Action |
| --- | --- |
| Command-N, Command-O, Command-S | New, open, save |
| Command-Shift-S | Save as on Mac, save a copy in Files on iOS |
| Command-Z, Command-Shift-Z | Undo, redo |
| Command-Return, Command-period, Command-Shift-A | Toggle playback, stop, audition |
| Command-[, Command-] | Previous bar, next bar |
| Command-Shift-I, Command-Shift-D | Insert a blank bar, copy the current bar |
| Command-I, Command-Shift-K | Import MIDI, toggle MIDI input |

Each Mac document has its own window. Importing MIDI creates a separate document. On iOS, open a project from Files or the app and save to the selected location. The scene asks before replacing unsaved edits. Importing MIDI creates an unsaved project. Backgrounding, audio interruption, and unplugging headphones stop playback. Press **Play** to resume.

If the file has changed on disk, save to another location to keep both versions. To reload the saved file on Mac, close and reopen the document. Use **Save as** first to keep your edits.

## Recover work

Studio keeps a local draft for each edited document in Application Support. The app writes after a 120 ms pause in editing and requests a checkpoint when a window loses application focus. A crash can lose the most recent edits. WebKit restarts reload the last captured project. On relaunch, the Mac app opens recovered drafts in separate unsaved windows. Each iOS scene checks for its draft and can recover a draft left by a discarded scene. Recovered files have no permission to overwrite the original. Choose a location when saving.

Each document or scene owns a nonpersistent WebKit view. The app loads the embedded HTML without granting access to a directory. A separate WebKit content world routes document commands. The host reads [projects](../blood/project/README.md) up to 2 MiB and MIDI files up to 2 MiB. Exports use native pickers. Studio streams WAV files up to 180,633,644 bytes through a private temporary file in chunks of at most 256 KiB. The app also accepts MIDI exports up to 16 MiB and Texel VST3 presets up to 1 MiB.

## Check both hosts

Run the Mac check from an unlocked desktop so macOS can write protected drafts and WAV files. Choose an installed simulator device type and runtime for the iOS check. The example uses an iPhone 17 with iOS 27.2.

```sh
bash experiments/apple/build.sh check "$html" "$out"
bash experiments/apple/check-simulator.sh "$html" "$out" \
  com.apple.CoreSimulator.SimDeviceType.iPhone-17 \
  com.apple.CoreSimulator.SimRuntime.iOS-27-2
```

The Mac check runs hidden windows. The simulator check creates one device in its own device set, captures `$out/iphone.png`, and removes that device. Both checks use the embedded editor, disconnect speaker output, verify stereo samples, decode synthetic MIDI events, import a MIDI file, and save and reload a two-bar project. They also simulate WebKit termination, test draft recovery, stream a WAV larger than 16 MiB, and reject conflicting file saves. The Mac check covers window isolation, revert refusal, and save retries. The simulator sends an audio interruption notification.

Both checks also load a synthetic page locally, test view isolation, decline and accept MIDI transfers, stream an archive, and exercise a WebKit blob download. In the site checkout, the check bundle includes the web sender with telemetry stubbed out. The standalone client uses a fixture for the same message format. With Texel included, both checks export a VST3 preset and load it again as a preset and as a JSON patch.

The checks substitute callbacks for system file pickers. Verify picker interactions, account login, hosted processing, external MIDI devices, audible output, and background recovery on hardware before release.

## Prepare distribution archives

Use a fresh output directory. Set `TUNE_APP_ID` to the registered app identifier, `TUNE_VERSION` to the release version, and `TUNE_BUILD` to its build number. Defaults are `build.tune.studio`, `1.0`, and `1`.

```sh
release=$(mktemp -d)
bash experiments/apple/distribute.sh prepare "$html" "$release"
```

The command builds `Mac.xcarchive` for Apple silicon and Intel and `iOS.xcarchive` for arm64 iPhone and iPad, with icons and debug symbols. The local Mac app has an ad hoc signature. The device app is unsigned. Prepare creates no profiles and installs nothing.

The optional signing commands require an authorized release environment. Set `TUNE_DEVELOPER_ID` to a Developer ID Application identity for Mac. The timestamp step contacts Apple. For iOS, set `TUNE_IOS_IDENTITY` to an Apple Distribution identity and `TUNE_IOS_PROFILE` to the matching distribution profile file.

```sh
bash experiments/apple/distribute.sh sign-mac "$html" "$release"
bash experiments/apple/distribute.sh sign-ios "$html" "$release"
```

The commands sign copies and produce `TuneBuild-Mac.zip` and `TuneBuild.ipa`. Keep release profiles and archives outside the checkout. Plan separate Mac notarization and stapling, iOS validation, device tests, and release review before distribution.

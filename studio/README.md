# TuneBuild Studio

Draw and resize notes in a piano roll, edit tempo, meter, velocity, and timed lyrics across up to 64 tracks, play a loop, and export MIDI or a stereo WAV from one offline HTML file. The Mac and iOS Simulator apps embed that same editor.

## Build the editor

Use Node.js 24 and npm 11. Run these commands in the directory containing this README.

```sh
npm ci --ignore-scripts
npm run verify
npm run build
npm test
```

Open `experiments/blood/build/Studio.html` in your browser. Drag a note to change its pitch, choose **Copy bar**, and edit the second bar. Choose **Felt upright** and press **Play** to hear both bars. **Save** downloads a project that preserves the instruments and edits. **Export MIDI** saves the notes. **Export WAV** renders the mix.

`Core.html` uses the same editor without Texel. Use `Studio.html` for projects that include a Texel track. Both documents work without a server or an account. Hosted creation, editing, and Clone run separately.

| To work on | Start with |
| --- | --- |
| Piano roll, section markers, lyrics, steps, and Texel instruments | [Use the editor](experiments/blood/README.md) |
| Saved files, MIDI, and playback | [Studio project format](experiments/blood/project/README.md) |
| Blood UI or the browser host | [Rebuild the runtime](vendor/blood/README.md) |
| Mac and iOS | [Build the Apple apps](experiments/apple/README.md) |

## Check the browsers

Install the Playwright browsers once. The tests run both documents offline in Chromium and WebKit at widths of 320 and 1,100 pixels. They capture stereo samples without sending audio to the speakers.

```sh
npx --no-install playwright-core install chromium webkit
npm run test:browser
```

## Source and dependencies

The [source inventory](source-manifest.json) records the SHA-256 of each input and the SDK revision. Run `npm run verify` before editing. After reviewing your edits, run `npm run verify -- --refresh` to update only the listed hashes. The npm package is private to prevent accidental publication. You can copy the whole Studio directory to build it separately.

[Blood](vendor/blood/README.md) supplies the UI. [Vapor Music](https://github.com/vaportown/vapor-music/releases/tag/v2.17.0) supplies the renderer. The local `tunebuild/texel` package contains the [Texel](https://github.com/vaportown/texel) playback and preset modules. See [dependency sources and rebuild instructions](vendor/README.md). The build includes [third-party notices](vendor/blood/NOTICES.txt) in both HTML files and writes `build/NOTICES.txt` beside them.

[esbuild](https://github.com/evanw/esbuild) bundles the editor. [Playwright](https://github.com/microsoft/playwright) drives the browser tests. Both are development dependencies.

The Studio source uses the [MIT license](LICENSE). Keep the dependency notices with redistributed builds.

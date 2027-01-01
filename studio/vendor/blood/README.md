# Rebuild the Blood runtime

Run `npm run build` from the Studio package root for JavaScript or Swift changes. It verifies [the source and runtime hashes](manifest.json) before using the compressed panel and browser host.

To reproduce both files from source, install [Blood 0.0.29](https://github.com/anomalyco/blood/releases/tag/v0.0.29) and put `blood` and `wasm-ld` on your path. The reference build uses arm64 macOS, LLVM LLD 21.1.8, Node.js 24, and npm 11. From the Studio package root, run

```sh
npm ci --ignore-scripts
npm run rebuild:blood
```

The command fetches the packages pinned in [package.lock](../../experiments/blood/package.lock), runs Blood checks and tests, and compiles the panel for WebAssembly. The [host adapter](../../experiments/blood/rebuild.mjs) forwards Studio redraws to the Blood frame loop and reads the embedded module. The command compares both outputs byte for byte with the uncompressed runtime. A different compiler or linker may produce different bytes.

Blood uses the package cache under `$XDG_CACHE_HOME/blood` or `~/.cache/blood`. With the pinned packages cached, set `BLOOD_OFFLINE=1` to rebuild offline.

After editing the Blood sources, regenerate the compressed inputs and their manifest, then build and test both editors.

```sh
npm run rebuild:blood -- --write
npm run build
npm test
npm run test:browser
```

Review the source diff and [license notices](NOTICES.txt) before distributing a rebuilt runtime.

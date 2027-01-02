// SPDX-License-Identifier: MIT
// The same dialog runs on the site and in an offline file. All dynamic
// names and file metadata go through textContent, never through this markup.
export const view = `
<style>
:host{all:initial;color-scheme:dark;--ink:#faf7f3;--soft:#bbbcc2;--line:#424348;--raised:#303135;--hot:#ff976b;--mint:#92d8bd}
*{box-sizing:border-box}
[hidden]{display:none!important}
dialog{color:var(--ink);background:#1b1b1e;border:1px solid var(--line);border-radius:17px;box-shadow:0 18px 72px #0007;padding:0;width:min(1024px,96vw);max-width:none;max-height:94vh;max-height:94dvh;overflow:auto;overscroll-behavior:contain;margin:auto;font:14px/1.46 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;letter-spacing:0}
dialog::backdrop{background:#070708c9;backdrop-filter:blur(5px)}
main,header,footer{padding:17px 21px}
header,footer,.line,.actions,.between,.tabs{display:flex;align-items:center;flex-wrap:wrap;gap:9px}
header,footer,.between{justify-content:space-between}
header{border-bottom:1px solid var(--line)}
footer{border-top:1px solid var(--line);background:#222326}
h2,h3,p{margin:0}
h2{font-size:18px;font-weight:630;letter-spacing:-.025em}
h3{font-size:14px;font-weight:640}
p,summary,.quiet,.value{color:var(--soft);font-size:13px}
strong{font-weight:600}
button,input,select{max-width:100%;min-width:0;background:var(--raised);font:inherit;line-height:1.25;color:inherit;border:1px solid #515158;border-radius:7px;padding:0 11px;min-height:37px}
button,select,input[type=range],summary,input[type=checkbox]{cursor:pointer}
button{font-weight:560}
button:hover:enabled,select:hover:enabled,summary:hover{color:white;border-color:#828389}
button:disabled,input:disabled,select:disabled{opacity:.52;cursor:default}
button[aria-pressed=true],button.primary{background:var(--hot);color:#241810;border-color:var(--hot)}
button[aria-pressed=true]:hover:enabled,button.primary:hover:enabled{background:#ffb498;color:#1b1210}
:focus-visible{outline:2px solid #ffb290;outline-offset:3px}
.tabs{gap:2px;padding:3px;border-radius:10px;background:#121215}
.tabs button{color:var(--soft);background:transparent;border-color:transparent;padding:0 15px;min-height:34px}
.tabs button[aria-pressed=true]:hover:enabled,.tabs button[aria-pressed=true]{background:#3d3e43;color:#fff;border-color:#54555a}
fieldset{border:0;padding:0;margin:0;min-width:0}
label{display:grid;gap:5px;min-width:0;font-size:13px;color:var(--soft)}
label>select,label>input{color:var(--ink);font-size:14px;width:100%}
input[type=number]{font-variant-numeric:tabular-nums;padding:0 5px}
input[type=checkbox]{width:17px;min-height:17px;accent-color:var(--hot);margin:0}
label.tick{display:flex;align-items:center;gap:7px}
input[type=range]{min-height:29px;padding:0;margin:0;accent-color:var(--hot);border:none}
main,.stack{display:grid;gap:15px;min-width:0}
main{gap:15px;padding-top:0}
main>.between{position:sticky;top:0;z-index:3;padding:13px 0;background:#1b1b1efc}
footer{position:sticky;bottom:0;z-index:2;padding-block:11px}
dialog{scroll-padding:85px 0}
dialog:has(#playcard[hidden]) footer{display:none}
dialog:has(#playcard[hidden]) .after{display:none}
#playcard[hidden]+#compare:has(#trial[hidden]){display:none}
#playcard[hidden]+#compare>:not(#trial){display:none}
#map{min-width:0}
#chart{background:#16161a;border-radius:8px;display:block;width:100%;height:145px}
#mapHelp{border-top:1px solid var(--line);padding-top:10px}
.columns{display:grid;grid-template-columns:1.08fr 1fr;gap:17px;align-items:start}
.card{padding:15px;border:1px solid var(--line);background:#242529;border-radius:12px;min-width:0}
#playcard{background:linear-gradient(160deg,#29292e,#222327)}
.split,.knobs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.message{flex-basis:190px;border-left:3px solid var(--mint);padding-left:10px;min-width:0;flex:1 1 190px}
.message[data-error]{border-color:var(--hot);color:#ffc2a9}
.value{font-variant-numeric:tabular-nums;color:var(--mint)}
#name{width:190px}
#face{display:block;min-width:0;width:100%;height:213px;touch-action:none;background:#141416;border-radius:9px;border:1px solid #44454c}
#face.draw{cursor:crosshair}
#keys{display:flex;gap:3px;height:85px;touch-action:none}
#keys button{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;padding:0 0 9px;font-size:12px;font-weight:650;background:#eeeae2;border:1px solid #fff6;color:#262529;border-radius:5px 5px 7px 7px;box-shadow:inset 0 -4px #0003;touch-action:none;user-select:none;-webkit-user-select:none}
#keys button.accidental{background:#151619;border-color:#52525b;color:#dedee4}
#keys button.pad{background:#404147;color:var(--ink);border-color:#64656b;border-top:3px solid var(--mint)}
#keys button[data-playing]{background:var(--hot);border-color:var(--hot);color:#191719;transform:translateY(2px)}
#keys small{font-size:10px;opacity:.7;font-variant-numeric:tabular-nums}
#keys .chosen{border-bottom:3px solid var(--hot)}
#pitch{width:68px}
.velocity{flex:1;min-width:90px}
#stats{font-variant-numeric:tabular-nums;color:var(--mint)}
#takes{display:grid;gap:11px}
.take{display:grid;grid-template-columns:64px 63px minmax(64px,1fr) 55px auto;gap:6px;align-items:end;border-top:1px solid var(--line);padding-top:9px}
.take.simple{grid-template-columns:64px 64px minmax(65px,1fr) auto}
.take .row{grid-column:1/-1;min-width:0;display:flex;align-items:center;gap:10px}
.take .row span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.take .row button,.small{padding:0 8px;min-height:30px;font-size:12px}
.take input,.take select{font-size:13px;padding:0 6px;min-height:34px}
.take label{font-size:12px}
.take .remove{width:34px;padding:0;min-height:34px}
.hint{grid-column:1/-1;color:#ffb99e;font-size:12px}
#fileInfo,#trialNote,#notice,#stats,#mixNote{overflow-wrap:anywhere}
#compare select{max-width:100%}
#trial{background:#18191b;padding:12px;border-radius:9px}
#trialTable{display:grid;gap:8px}
#trialTable div{display:flex;align-items:center;justify-content:space-between;gap:9px;flex-wrap:wrap}
#trialTable span{flex:1;min-width:130px}
#loading{height:3px;overflow:hidden;border-radius:3px;background:#45454a}
#loading::after{content:"";display:block;height:3px;width:33%;background:var(--hot);animation:working 1.4s infinite ease-in-out alternate}
@keyframes working{from{transform:translateX(0)}to{transform:translateX(200%)}}
@media(prefers-reduced-motion:reduce){#loading::after{animation:none;width:100%}}
@media(max-width:825px){
  .columns{grid-template-columns:minmax(0,1fr)}
footer{position:static}
dialog{scroll-padding:100px 0 25px}
#chart{height:105px}
main>.between{position:static;padding:0}
main{padding-top:12px}
#before{display:contents}
#before:has(#map) + .stack{display:contents}
#before #map{order:2}
#before:has(#map) + .stack #recordings{order:1}
#before:has(#map) + .stack .after{order:3}
#before #trial{order:3}
#before #compare{order:4}
  main,header,footer{padding:13px}
  .card{padding:12px}
  header h2{flex:1}
  .tabs{width:100%;order:3}
  .tabs button{flex:1;padding:0 6px}
  #face{height:175px}
  #keys{height:74px}
  .compact{font-size:12px}
}
@media(max-width:480px){
  dialog{width:100vw;height:100dvh;max-height:100dvh;border-radius:0;border:0}
  main,header,footer{padding:12px}
  .card{padding:11px}
  .stack{gap:11px}
  .take{grid-template-columns:50px 54px minmax(56px,1fr) 43px 32px;gap:5px}
  .take .remove{width:31px}
  .take input{padding:0 3px}
  #keys{gap:2px}
  #keys button{font-size:10px}
  #keys small{font-size:9px}
  button{padding:0 9px;min-height:40px}
  #name{width:150px}
  #face{height:155px}
  input[type=text],select{font-size:16px}
  .line,.actions{gap:7px}
  #output{width:100%}
}
</style>
<dialog aria-labelledby="title">
<header>
  <h2 id="title">Build an instrument</h2>
  <div class="tabs" role="group" aria-label="Instrument type">
    <button id="motion" aria-pressed="true">Movement</button>
    <button id="keysTab" aria-pressed="false">Keys</button>
    <button id="kitTab" aria-pressed="false">Kit</button>
  </div>
  <div class="actions"><button id="open">Open</button><button id="close" autofocus>Close</button></div>
  <input hidden type="file" id="json" accept=".json,.vstpreset">
</header>
<main>
  <div class="between">
    <div class="line"><input aria-label="Instrument name" id="name" maxlength="31" type="text" autocomplete="off" spellcheck="false">
      <button id="example">Example</button></div>
    <p class="message" role="status" id="notice"></p><button id="cancel" hidden>Cancel</button>
  </div>
  <div id="loading" hidden></div>
  <div class="columns">
    <div class="stack" id="before">
      <section class="card stack" id="playcard" aria-label="Play instrument">
        <div class="between"><h3 id="faceTitle">Draw a path</h3>
          <div class="actions"><button id="play" class="primary">Play</button><button id="stop">Stop</button></div>
        </div>
        <canvas id="face" width="900" height="400" aria-label="Gesture path"></canvas>
        <div class="between" id="pathLine">
          <button class="small" id="undo">Undo path</button>
          <button class="small" id="flat">Hold position</button><span class="value" id="time"></span>
        </div>
        <p id="instructions"></p>
        <p id="mixer" hidden></p>
        <div id="keys" role="group" aria-label="Play notes"></div>
        <div class="line">
          <label>Key<input type="number" id="pitch" min="0" max="127" value="57"></label>
          <label class="velocity"><span class="between">Velocity <span class="value" id="v"></span></span>
            <input type="range" id="velocity" min="1" max="127" value="106"></label>
          <label id="roundLabel" hidden>Take<select id="round"></select></label>
          <button id="midi" class="small" aria-pressed="false">MIDI</button>
        </div>
        <p class="compact">Press A through L, or play the keys above. Drag up for pressure and sideways to bend.</p>
      </section>
      <section class="card stack" id="compare" aria-label="Listening test">
        <div class="between"><h3>Listen blind</h3><button class="small" id="reference">Add reference</button></div>
        <input id="refFile" hidden type="file" accept=".wav">
        <p id="refLabel">Compare at matched levels. You can add a separate WAV of this note as a reference.</p>
        <div class="line"><select id="against" aria-label="Compare against"></select><button id="test">Compare</button></div>
        <div class="stack" id="trial" hidden>
          <div class="line" id="players"></div>
          <p id="trialNote">Which do you prefer?</p>
          <div class="line" id="votes"></div>
          <div id="trialTable"></div>
        </div>
      </section>
    </div>
    <div class="stack" id="right">
      <section id="shape" class="card stack" aria-label="Movement controls">
        <div class="between"><h3>Sound engine</h3>
          <select id="mode" aria-label="Movement engine"><option value="body">Coupled bodies</option><option value="phase">Phase &amp; feedback</option><option value="grains">Grain cloud</option></select>
        </div>
        <p id="about"></p>
        <label>Starting sound<select id="library"></select></label>
        <div class="split">
          <label><span id="firstLabel">Exciter</span><select id="first"></select></label>
          <label id="secondLabel">Second source<select id="second"></select></label>
        </div>
        <div class="knobs" id="knobs"></div>
        <div class="line">
          <label class="velocity">Root key<input type="number" id="root" value="57" min="0" max="127"></label>
          <label class="velocity">Seed<input type="number" id="seed" value="1597" min="1" max="4294967295"></label>
          <button id="newSeed">New seed</button>
        </div>
        <details>
          <summary>Set a position with the keyboard</summary>
          <div class="split">
            <label>Horizontal<input type="range" id="x" min="0" max="100" value="46"></label>
            <label>Vertical<input type="range" id="y" min="0" max="100" value="70"></label>
          </div>
          <button id="position">Use this position</button>
        </details>
      </section>
      <section id="recordings" hidden class="card stack" aria-label="Source notes">
        <div class="between"><h3>Source notes</h3><button id="add">Add WAVs</button></div>
        <input id="wavs" type="file" hidden multiple accept=".wav">
        <p id="fileInfo"></p>
        <div id="takes"></div>
        <div class="actions"><button id="current">Use editor sound</button><button id="clear">Clear notes</button></div>
      </section>
      <section id="map" class="card stack" aria-label="Note mapping" hidden>
        <h3>Map the notes</h3>
        <canvas id="chart" width="816" height="290" aria-label="Pitch and velocity of each source"></canvas>
        <div class="split">
          <label>Sound<select id="method"><option value="fit">Detailed fit</option><option value="compact">Compact fit</option><option value="hybrid">Hybrid</option><option value="sample">Sampler</option></select></label>
          <label>Technique<select id="style"></select></label>
          <label id="attackLabel">Recorded attack<select id="attack"><option value="12">12 ms</option><option value="24">24 ms</option><option value="48" selected>48 ms</option><option value="96">96 ms</option><option value="0">Share a budget</option></select></label>
          <label id="budgetLabel">Audio budget (KiB)<input id="budget" type="number" min="0" max="108" value="18"></label>
        </div>
        <p id="privacy"></p>
        <div class="line">
          <label class="tick"><input type="checkbox" id="blend" checked>Blend layers</label>
          <label class="tick"><input type="checkbox" id="alternate">Vary repeats</label>
          <label class="tick" id="loopLabel"><input type="checkbox" id="sustain">Sustain</label>
        </div>
        <div class="actions"><button class="primary" id="build">Build</button><button id="search">Find three fits</button></div>
        <p id="mapHelp"></p>
      </section>
      <section class="card stack after" aria-label="Instrument details">
        <h3>Export details</h3>
        <p id="stats"></p>
        <p id="limits"></p>
      </section>
    </div>
  </div>
</main>
<footer>
  <div class="actions"><select id="output" aria-label="Export format"></select><button id="save">Download</button></div>
  <div class="actions"><button id="edit">Edit one sound</button><button id="mix">Hear in track</button>
    <button class="primary" id="apply">Use in Studio</button></div>
  <p id="mixNote" hidden></p>
</footer>
</dialog>`

// SPDX-License-Identifier: MIT
import {createPlayer} from './player.mjs';
import {compileSheet} from './sheet.mjs';

const css = `:host{display:flex;align-items:center;gap:.75em;font:inherit}:host([hidden]){display:none}
button{font:inherit;color:inherit;background:none;border:1px solid;border-radius:999px;min-width:5.5em;min-height:44px;cursor:pointer}
button:focus-visible{outline:2px solid;outline-offset:3px}
progress{flex:1;min-width:0;height:4px;accent-color:currentColor}span{overflow-wrap:anywhere}`;

/** <tune-player score="v19…"> or <tune-player>a song sheet</tune-player> */
export function defineTunePlayer(tag = 'tune-player') {
  if (customElements.get(tag)) return customElements.get(tag);
  class TunePlayer extends HTMLElement {
    #player; #button; #bar; #note;
    constructor() {
      super();
      const root = this.attachShadow({mode: 'open'}), add = (name, text) => {
        const node = document.createElement(name);
        if (text) node.textContent = text;
        root.append(node);
        return node;
      };
      add('style', css);
      this.#button = add('button', 'Play');
      this.#bar = add('progress');
      this.#bar.setAttribute('aria-label', 'Position in the song');
      this.#bar.value = 0;
      this.#note = add('span');
      this.#note.setAttribute('role', 'status');
      this.#button.onclick = () => this.toggle();
    }
    get score() { return this.getAttribute('score') ?? compileSheet(this.textContent, {seed: Number(this.getAttribute('seed') ?? 1)}).score; }
    get player() {
      return this.#player ??= createPlayer({
        loop: this.hasAttribute('loop'),
        onTick: () => { this.#bar.value = this.#player.duration ? this.#player.time / this.#player.duration : 0; },
        onEnd: () => this.#show('Play'),
        onError: error => this.#show('Play', error.message)
      });
    }
    async toggle() {
      const player = this.player;
      if (player.state === 'playing') { player.pause(); this.#show('Play'); return; }
      this.#show('Loading');
      try {
        await (player.state === 'paused' ? player.play() : player.play(this.score));
        this.#show('Pause');
      } catch (error) { this.#show('Play', error.name === 'AbortError' ? '' : error.message); }
    }
    #show(label, note = '') { this.#button.textContent = label; this.#note.textContent = note; }
    disconnectedCallback() { this.#player?.dispose(); this.#player = undefined; this.#show('Play'); }
  }
  customElements.define(tag, TunePlayer);
  return TunePlayer;
}

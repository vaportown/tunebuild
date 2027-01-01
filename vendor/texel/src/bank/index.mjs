// SPDX-License-Identifier: MIT
import {build} from './recipe.mjs'
import {pads} from './pads.mjs'
import {keys} from './keys.mjs'
import {leads} from './leads.mjs'
import {scenes} from './scenes.mjs'
import {foley} from './foley.mjs'
import {drums} from './drums.mjs'
import {effects} from './effects.mjs'
import {ensembles} from './ensembles.mjs'
import {machines} from './machines.mjs'

// Populate the menu without compiling a model for each menu item.
// The first six addresses also identify the original compact patches.
export function bank(originals) {
  const presets = [...originals]
  const catalog = originals.map(({name,mode}) => ({name,mode,group:'Originals'}))
  function add(group,recipes) {
    for (const [name,mode,root,duration,seed,controls,write] of recipes) {
      let patch
      catalog.push({name,mode,group})
      Object.defineProperty(presets,presets.length,{enumerable:true, get() {
        if (!patch) {
          const sound = build({name,mode,root,duration,seed,controls,write})
          for (const value of Object.values(sound.model)) if (Array.isArray(value)) Object.freeze(value)
          Object.freeze(sound.model)
          patch = Object.freeze(sound)
        }
        return patch
      }})
    }
  }
  add('Pads',pads)
  add('Keys',keys)
  add('Bass and leads',leads)
  add('Soundscapes',scenes)
  add('Foley',foley)
  add('Drums',drums)
  add('Effects',effects)
  add('Ensembles',ensembles)
  add('Machines',machines)
  return {presets:Object.freeze(presets),catalog:Object.freeze(catalog.map(p => Object.freeze(p)))}
}

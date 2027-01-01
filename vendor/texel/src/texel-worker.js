// SPDX-License-Identifier: MIT
import {fit} from './fit.mjs'
import {bounce} from './engine.mjs'
import {encodeWav} from './wav.mjs'
import {audition} from './audition.mjs'

self.onmessage = ({data}) => {
  try {
    if (data.type === 'export') {
      const {format = 'pcm24',...note} = data.options
      const wav = encodeWav(bounce(data.patch,note),note.sampleRate,{format})
      self.postMessage({wav},[wav.buffer])
    } else {
      const options = data.options ?? {}
      if (data.progress) options.onProgress = stage => self.postMessage({stage})
      const patch = fit(data.channels,data.sampleRate,options)
      if (data.type === 'preview') {
        const preview = audition(patch,data.channels,data.sampleRate)
        self.postMessage({preview},[...preview.original,...preview.fitted].map(x=>x.buffer))
      } else self.postMessage({patch})
    }
  } catch (error) {
    self.postMessage({error: error.message})
  }
}

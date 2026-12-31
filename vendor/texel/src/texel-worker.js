// SPDX-License-Identifier: MIT
import {fit} from './fit.mjs'

self.onmessage = ({data}) => {
  try {
    self.postMessage({patch: fit(data.channels, data.sampleRate, data.options)})
  } catch (error) {
    self.postMessage({error: error.message})
  }
}

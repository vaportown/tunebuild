// SPDX-License-Identifier: MIT
import {createLivePlayer} from 'vapor-music/live';
import {startWorker} from './locate.mjs';

/**
 * Play a score or a sheet, and change it on a downbeat while it plays.
 * See LivePlayer in vapor-music for play(), edit(), pause(), and snapshot().
 */
export const createPlayer = (options = {}) =>
  createLivePlayer({createWorker: () => startWorker('music-worker', import.meta.url), ...options});

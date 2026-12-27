// SPDX-License-Identifier: MIT
import {performanceFor} from 'vapor-music/check';
import {openProject} from './patterns.mjs';

const format = 'tunebuild/project-1';
const maxBytes = 2_000_000;
const layers = ['melody','harmony','groove','instruments'];
const invalid = () => new RangeError('Choose a tunebuild project file.');

function checkSize(content) {
  if (typeof content !== 'string') throw invalid();
  if (content.length > maxBytes || new TextEncoder().encode(content).length > maxBytes)
    throw new RangeError('Choose a project under 2 MB.');
}

function metadata(keep,from) {
  if (!Array.isArray(keep) || keep.length > layers.length || new Set(keep).size !== keep.length ||
      ![...keep].every(k => layers.includes(k))) throw invalid();
  if (from !== null && (typeof from !== 'string' || !/^[a-z0-9-]{3,30}(?:\/[a-z0-9-]{1,48}){2}$/.test(from))) throw invalid();
  return {keep:[...keep],from};
}

/** The .tunebuild file carries the accepted score, its rules and links,
 * the protected layers, and an optional source reference. */
export function encodeProjectFile(project,{keep=[],from=null} = {}) {
  const meta = metadata(keep,from);
  const content = JSON.stringify({format,project:openProject(project),...meta});
  checkSize(content);
  return content;
}

/** Restore a saved project against the accepted score. Recovery can
 * discard incompatible editing data, never substitute a different score. */
export function restoreSnapshot({score,project},{recover=false} = {}) {
  if (typeof score !== 'string') throw invalid();
  const p = performanceFor(score);
  if (!Number.isFinite(p.seconds) || p.seconds <= 0 || !p.events.some(e => e.vel > 0 && e.d > 0))
    throw new RangeError('Choose a project with a playable score.');
  try {
    const opened = openProject(project);
    if (opened.score !== score) throw new RangeError('The saved rules disagree with the song.');
    return {project:opened};
  } catch (error) {
    if (recover !== true) throw error;
    return {score,recovered:true};
  }
}

export function decodeProjectFile(content,options) {
  checkSize(content);
  let file;
  try { file = JSON.parse(content); } catch { throw invalid(); }
  if (file?.format !== format || Object.keys(file).length !== 4 || typeof file.project?.score !== 'string') throw invalid();
  const meta = metadata(file.keep,file.from);
  return {...restoreSnapshot({score:file.project.score,project:file.project},options),...meta};
}

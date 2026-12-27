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

/** Recover only a playable snapshot. Never return rules or links from
 * a project that cannot reproduce its own score. */
export function decodeProjectFile(content,{recover=false} = {}) {
  checkSize(content);
  let file;
  try { file = JSON.parse(content); } catch { throw invalid(); }
  if (file?.format !== format || Object.keys(file).length !== 4 || typeof file.project?.score !== 'string') throw invalid();
  const meta = metadata(file.keep,file.from);
  const {score} = file.project;
  const p = performanceFor(score);
  if (!Number.isFinite(p.seconds) || p.seconds <= 0 || !p.events.some(e => e.vel > 0 && e.d > 0))
    throw new RangeError('Choose a project with a playable score.');
  try {
    return {project:openProject(file.project),...meta};
  } catch (error) {
    if (recover !== true) throw error;
    return {score,...meta,recovered:true};
  }
}

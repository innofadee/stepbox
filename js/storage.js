import { createDemoProject, createEmptySteps, createVocalTrack } from './data.js';

const STORAGE_KEY = 'stepbox_project_v2';

function normalizeProject(parsed) {
  if (!parsed.theme) parsed.theme = 'eva01';
  if (typeof parsed.bpmLock !== 'boolean') parsed.bpmLock = false;
  if (typeof parsed.chainEnabled !== 'boolean') parsed.chainEnabled = false;
  if (!Array.isArray(parsed.chain) || !parsed.chain.length) parsed.chain = [0, 0, 1, 0];
  if (typeof parsed.stagedMutesMode !== 'boolean') parsed.stagedMutesMode = false;
  // Seamlessly migrate existing 6-track saves to 7 tracks by appending T7 VOCAL
  if (Array.isArray(parsed.tracks) && parsed.tracks.length === 6) {
    parsed.tracks.push(createVocalTrack());
    if (Array.isArray(parsed.patterns)) {
      parsed.patterns.forEach((ptn) => {
        if (Array.isArray(ptn.tracks) && ptn.tracks.length === 6) {
          ptn.tracks.push(createEmptySteps(60));
        }
      });
    }
  }
  return parsed;
}

export function loadProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDemoProject();
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      parsed.version !== 2 ||
      !Array.isArray(parsed.tracks) ||
      !parsed.tracks[0]?.isDrum ||
      !Array.isArray(parsed.patterns)
    ) {
      return createDemoProject();
    }
    return normalizeProject(parsed);
  } catch (_) {
    return createDemoProject();
  }
}

export function saveProject(project) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    return true;
  } catch (_) {
    return false;
  }
}

export function clearProjectStorage() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (_) {
    // ignore
  }
}

export function exportProjectJson(project) {
  return JSON.stringify(project, null, 2);
}

export function parseProjectJson(text) {
  const parsed = JSON.parse(text);
  if (
    !parsed ||
    !Array.isArray(parsed.tracks) ||
    parsed.tracks.length < 6 ||
    !parsed.tracks[0]?.isDrum ||
    !Array.isArray(parsed.patterns)
  ) {
    throw new Error('Invalid StepBox v2 project file.');
  }
  return normalizeProject(parsed);
}

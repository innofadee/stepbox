import { createDemoProject } from './data.js';

const STORAGE_KEY = 'stepbox_project_v2';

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
    return parsed;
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
    parsed.tracks.length !== 6 ||
    !parsed.tracks[0]?.isDrum ||
    !Array.isArray(parsed.patterns)
  ) {
    throw new Error('Invalid StepBox v2 project file.');
  }
  return parsed;
}

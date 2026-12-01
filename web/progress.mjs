export const BACKUP_FORMAT = "system-design-practice-progress";
export const BACKUP_VERSION = 1;

export function emptyProgress() {
  return { completed_lessons: [], practice_labs: {} };
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeProgress(value, modules = null) {
  if (!isRecord(value) || !Array.isArray(value.completed_lessons) || !isRecord(value.practice_labs)) {
    throw new Error("Progress data has an invalid shape.");
  }
  if (value.completed_lessons.length > 1000 || value.completed_lessons.some(lesson => typeof lesson !== "string" || !lesson.trim() || lesson.length > 200)) {
    throw new Error("Progress data contains invalid completed lessons.");
  }

  const labsById = modules === null
    ? null
    : new Map(modules.flatMap(module => module.labs.map(lab => [lab.id, lab])));
  const practiceLabs = {};
  for (const [id, record] of Object.entries(value.practice_labs)) {
    if (labsById && !labsById.has(id)) throw new Error(`Unknown lab in progress backup: ${id}`);
    if (!isRecord(record)) throw new Error(`Progress data for ${id} is invalid.`);

    const completed = record.completed ?? false;
    const bestScore = record.best_score ?? 0;
    const attempts = record.attempts ?? 0;
    const solutionViewed = record.solution_viewed ?? false;
    if (typeof completed !== "boolean" || typeof solutionViewed !== "boolean"
      || !Number.isFinite(bestScore) || bestScore < 0 || bestScore > 100
      || !Number.isSafeInteger(attempts) || attempts < 0) {
      throw new Error(`Progress data for ${id} contains invalid values.`);
    }

    let savedConfig = null;
    if (record.saved_config !== undefined && record.saved_config !== null) {
      if (!isRecord(record.saved_config)) throw new Error(`Saved configuration for ${id} is invalid.`);
      const lab = labsById?.get(id);
      savedConfig = {};
      for (const [key, number] of Object.entries(record.saved_config)) {
        if (!Number.isFinite(number)) throw new Error(`Saved configuration for ${id} contains an invalid value.`);
        if (lab) {
          const parameter = lab.parameters.find(item => item.key === key);
          if (!parameter || number < parameter.min || number > parameter.max) {
            throw new Error(`Saved configuration for ${id} contains an unknown or out-of-range parameter.`);
          }
        }
        savedConfig[key] = number;
      }
    }

    practiceLabs[id] = {
      completed,
      best_score: bestScore,
      attempts,
      saved_config: savedConfig,
      solution_viewed: solutionViewed,
    };
  }

  return {
    completed_lessons: [...new Set(value.completed_lessons)],
    practice_labs: practiceLabs,
  };
}

export function mergeProgress(local, imported) {
  const current = normalizeProgress(local);
  const incoming = normalizeProgress(imported);
  const merged = {
    completed_lessons: [...new Set([...current.completed_lessons, ...incoming.completed_lessons])],
    practice_labs: { ...current.practice_labs },
  };

  for (const [id, importedRecord] of Object.entries(incoming.practice_labs)) {
    const localRecord = merged.practice_labs[id] || {
      completed: false,
      best_score: 0,
      attempts: 0,
      saved_config: null,
      solution_viewed: false,
    };
    const importedIsBest = importedRecord.best_score > localRecord.best_score;
    merged.practice_labs[id] = {
      completed: localRecord.completed || importedRecord.completed,
      best_score: Math.max(localRecord.best_score, importedRecord.best_score),
      attempts: Math.max(localRecord.attempts, importedRecord.attempts),
      saved_config: importedIsBest ? importedRecord.saved_config : (localRecord.saved_config || importedRecord.saved_config),
      solution_viewed: localRecord.solution_viewed || importedRecord.solution_viewed,
    };
  }
  return merged;
}

export function serializeProgressBackup(progress, exportedAt = new Date().toISOString()) {
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: exportedAt,
    progress: normalizeProgress(progress),
  }, null, 2);
}

export function parseProgressBackup(text, modules) {
  if (typeof text !== "string" || text.length > 1_000_000) {
    throw new Error("The backup file is too large or unreadable.");
  }
  let backup;
  try {
    backup = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (!isRecord(backup) || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION) {
    throw new Error("This is not a supported progress backup.");
  }
  return normalizeProgress(backup.progress, modules);
}

export function createProgressStore(storage, key) {
  return {
    load() {
      const raw = storage.getItem(key);
      if (raw === null) return emptyProgress();
      try {
        return normalizeProgress(JSON.parse(raw));
      } catch {
        return emptyProgress();
      }
    },
    save(progress) {
      storage.setItem(key, JSON.stringify(normalizeProgress(progress)));
    },
  };
}
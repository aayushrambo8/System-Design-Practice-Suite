export type LabProgress = {
  completed: boolean;
  best_score: number;
  attempts: number;
  saved_config: Record<string, number> | null;
  solution_viewed: boolean;
};

export type Progress = {
  completed_lessons: string[];
  practice_labs: Record<string, LabProgress>;
};

export const emptyProgress = (): Progress => ({
  completed_lessons: [],
  practice_labs: {},
});

export function normalizeProgress(value: unknown): Progress {
  if (!value || typeof value !== "object") throw new Error("Invalid progress data.");
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.completed_lessons) || !record.practice_labs || typeof record.practice_labs !== "object") {
    throw new Error("Invalid progress data.");
  }
  const practiceLabs: Record<string, LabProgress> = {};
  for (const [id, raw] of Object.entries(record.practice_labs as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") throw new Error(`Invalid progress for ${id}.`);
    const item = raw as Record<string, unknown>;
    const savedConfig = item.saved_config == null ? null : item.saved_config as Record<string, number>;
    practiceLabs[id] = {
      completed: Boolean(item.completed),
      best_score: Number(item.best_score ?? 0),
      attempts: Number(item.attempts ?? 0),
      saved_config: savedConfig,
      solution_viewed: Boolean(item.solution_viewed),
    };
  }
  return {
    completed_lessons: [...new Set(record.completed_lessons as string[])],
    practice_labs: practiceLabs,
  };
}

export function parseProgressBackup(text: string): Progress {
  if (text.length > 1_000_000) throw new Error("The backup file is too large.");
  const backup = JSON.parse(text);
  if (backup.format !== "system-design-practice-progress" || backup.version !== 1) {
    throw new Error("This is not a supported progress backup.");
  }
  return normalizeProgress(backup.progress);
}

export function serializeProgressBackup(progress: Progress): string {
  return JSON.stringify({
    format: "system-design-practice-progress",
    version: 1,
    exported_at: new Date().toISOString(),
    progress: normalizeProgress(progress),
  }, null, 2);
}

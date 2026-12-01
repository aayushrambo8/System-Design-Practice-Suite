import assert from "node:assert/strict";
import test from "node:test";
import {
  createProgressStore,
  emptyProgress,
  mergeProgress,
  parseProgressBackup,
  serializeProgressBackup,
} from "./progress.mjs";

const modules = [{
  id: "m1",
  labs: [{ id: "m1-l1", parameters: [{ key: "workers", min: 1, max: 10 }] }],
}];

test("progress backup round-trips with a validated saved configuration", () => {
  const progress = {
    completed_lessons: ["Latency & Throughput"],
    practice_labs: {
      "m1-l1": { completed: true, best_score: 95, attempts: 3, saved_config: { workers: 8 }, solution_viewed: true },
    },
  };
  const restored = parseProgressBackup(serializeProgressBackup(progress), modules);
  assert.deepEqual(restored, progress);
});

test("invalid and unsupported backups are rejected", () => {
  assert.throws(() => parseProgressBackup("{", modules), /valid JSON/);
  assert.throws(() => parseProgressBackup("{}", modules), /supported progress backup/);
  assert.throws(() => parseProgressBackup("x".repeat(1_000_001), modules), /too large/);
  assert.throws(() => parseProgressBackup(serializeProgressBackup({
    completed_lessons: [],
    practice_labs: { "m1-l1": { completed: false, best_score: 0, attempts: 0, saved_config: { workers: 11 }, solution_viewed: false } },
  }), modules), /out-of-range/);
});

test("import merging preserves local completion and combines lab progress", () => {
  const local = {
    completed_lessons: ["Request Lifecycle"],
    practice_labs: {
      "m1-l1": { completed: true, best_score: 70, attempts: 4, saved_config: { workers: 5 }, solution_viewed: false },
    },
  };
  const imported = {
    completed_lessons: ["Latency & Throughput"],
    practice_labs: {
      "m1-l1": { completed: false, best_score: 92, attempts: 2, saved_config: { workers: 9 }, solution_viewed: true },
    },
  };
  assert.deepEqual(mergeProgress(local, imported), {
    completed_lessons: ["Request Lifecycle", "Latency & Throughput"],
    practice_labs: {
      "m1-l1": { completed: true, best_score: 92, attempts: 4, saved_config: { workers: 9 }, solution_viewed: true },
    },
  });
});

test("local progress store persists data and tolerates malformed saved JSON", () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const store = createProgressStore(storage, "progress");
  const progress = { completed_lessons: ["Request Lifecycle"], practice_labs: {} };
  store.save(progress);
  assert.deepEqual(store.load(), progress);
  values.set("progress", "not-json");
  assert.deepEqual(store.load(), emptyProgress());
});
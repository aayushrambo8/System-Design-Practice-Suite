import {
  createProgressStore,
  emptyProgress,
  mergeProgress,
  parseProgressBackup,
  serializeProgressBackup,
} from "./progress.mjs";

const PROGRESS_STORAGE = "system-design-practice.progress.v1";
const moduleList = document.querySelector("#module-list");
const stage = document.querySelector("#stage");
const dialog = document.querySelector("#backup-dialog");
const backupStatus = document.querySelector("#backup-status");
const backupFile = document.querySelector("#backup-file");
const progressStore = createProgressStore({
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
}, PROGRESS_STORAGE);

let modules = [];
let activeLab = null;
let expandedModuleId = null;
let config = {};
let activeResult = null;
let simulationTimer = null;
let toastTimer = null;
let progressStorageAvailable = true;
let progress = loadProgress();

function loadProgress() {
  try {
    return progressStore.load();
  } catch {
    progressStorageAvailable = false;
    return emptyProgress();
  }
}

function saveProgress(nextProgress = progress) {
  progress = nextProgress;
  try {
    progressStore.save(progress);
    progressStorageAvailable = true;
  } catch {
    progressStorageAvailable = false;
  }
  renderProgress();
  return progressStorageAvailable;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function labRecord(id) {
  return progress.practice_labs[id] || { completed: false, best_score: 0, attempts: 0, saved_config: null, solution_viewed: false };
}

function renderProgress() {
  const completed = Object.values(progress.practice_labs).filter(record => record.completed).length;
  const percent = Math.round(completed / 27 * 100);
  const label = document.querySelector("#progress-label");
  const fill = document.querySelector("#progress-fill");
  const completedLabel = document.querySelector("#completed-label");
  if (label) label.textContent = `${percent}%`;
  if (completedLabel) completedLabel.textContent = completed;
  if (fill) fill.style.width = `${percent}%`;
  moduleList.querySelectorAll("[data-module]").forEach(button => {
    const module = modules.find(item => item.id === button.dataset.module);
    if (!module) return;
    const finished = module.labs.filter(lab => labRecord(lab.id).completed).length;
    const count = button.querySelector(".module-count");
    if (count) count.textContent = `${finished}/3`;
    const fill = button.querySelector(".module-mini-track i");
    if (fill) fill.style.width = `${finished / 3 * 100}%`;
    button.classList.toggle("module-complete", finished === 3);
  });
}

function renderSidebar() {
  moduleList.innerHTML = modules.map((module, index) => {
    const finished = module.labs.filter(lab => labRecord(lab.id).completed).length;
    const selected = activeLab && activeLab.id.startsWith(`${module.id}-`);
    const expanded = module.id === expandedModuleId;
    const labs = module.labs.map((lab, labIndex) => {
      const current = activeLab?.id === lab.id;
      const completed = labRecord(lab.id).completed;
      return `<button class="lab-nav-item ${current ? "active" : ""} ${completed ? "complete" : ""}" data-lab-id="${escapeHtml(lab.id)}" aria-current="${current ? "page" : "false"}"><span class="lab-nav-number">${completed ? "✓" : String(labIndex + 1).padStart(2, "0")}</span><span class="lab-nav-title">${escapeHtml(lab.title)}</span><span class="lab-nav-state">${current ? "NOW" : ""}</span></button>`;
    }).join("");
    return `<section class="module-group">
      <button class="module-button ${selected ? "active" : ""} ${expanded ? "expanded" : ""}" data-module="${escapeHtml(module.id)}" data-module-toggle="${escapeHtml(module.id)}" aria-expanded="${expanded}" aria-controls="module-labs-${escapeHtml(module.id)}" aria-current="${selected ? "location" : "false"}">
        <span class="module-number">${String(index + 1).padStart(2, "0")}</span><span class="module-copy"><span class="module-title">${escapeHtml(module.title)}</span><span class="module-mini-track"><i style="width:${finished / 3 * 100}%"></i></span></span><span class="module-count">${finished}/3</span><span class="module-chevron" aria-hidden="true">${expanded ? "−" : "+"}</span>
      </button>
      <nav class="module-labs" id="module-labs-${escapeHtml(module.id)}" aria-label="${escapeHtml(module.title)} labs" ${expanded ? "" : "hidden"}>${labs}</nav>
    </section>`;
  }).join("");
  renderProgress();
}

function formatNumber(number, digits = 0) {
  return Number(number).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function controlMarkup(parameter) {
  const value = Number(config[parameter.key] ?? activeLab.initial_config[parameter.key]);
  const label = escapeHtml(parameter.label);
  const unit = escapeHtml(parameter.unit);
  const description = escapeHtml(parameter.description);
  if (parameter.unit === "on/off") {
    return `<div class="control-row">
      <div class="switch-row"><div><div class="control-label">${label}</div><div class="control-description">${description}</div></div>
        <input aria-label="${label}" class="switch-input" type="checkbox" data-param="${escapeHtml(parameter.key)}" ${value >= 0.5 ? "checked" : ""} />
      </div>
    </div>`;
  }
  return `<div class="control-row">
    <div class="control-label-row"><label class="control-label" for="control-${escapeHtml(parameter.key)}">${label}</label><span class="control-value" id="value-${escapeHtml(parameter.key)}">${formatNumber(value)} ${unit}</span></div>
    <div class="control-description">${description}</div>
    <div class="range-line"><span class="range-bound">${formatNumber(parameter.min)}</span><input id="control-${escapeHtml(parameter.key)}" aria-label="${label}" type="range" min="${parameter.min}" max="${parameter.max}" step="${parameter.step}" value="${value}" data-param="${escapeHtml(parameter.key)}" /><span class="range-bound">${formatNumber(parameter.max)}</span></div>
  </div>`;
}

function diagramMarkup() {
  const icons = ["↗", "▤", "◈", "⌁"];
  const pieces = [];
  activeLab.diagram.forEach((node, index) => {
    pieces.push(`<div class="flow-node"><span class="flow-node-icon">${icons[index % icons.length]}</span><span>${escapeHtml(node.label)}</span></div>`);
    if (index < activeLab.diagram.length - 1) pieces.push(`<span class="flow-arrow" aria-hidden="true">→</span>`);
  });
  return pieces.join("");
}

function solutionMarkup() {
  const record = labRecord(activeLab.id);
  const controls = activeLab.parameters.map(parameter => `<div class="reference-value"><span>${escapeHtml(parameter.label)}</span><strong>${formatNumber(activeLab.reference_config[parameter.key])} ${escapeHtml(parameter.unit === "on/off" ? (activeLab.reference_config[parameter.key] ? "ON" : "OFF") : parameter.unit)}</strong></div>`).join("");
  const steps = activeLab.solution_steps.map(step => `<li>${escapeHtml(step)}</li>`).join("");
  return `<section class="panel solution-card ${record.solution_viewed ? "solution-open" : ""}">
    <button class="solution-toggle" data-action="toggle-solution" aria-expanded="${record.solution_viewed}">
      <span class="solution-symbol">⌘</span><span><strong>Inspect reference solution</strong><small>Reasoning, trade-offs & target values</small></span><span class="solution-chevron">⌄</span>
    </button>
    <div class="solution-body" ${record.solution_viewed ? "" : "hidden"}>
      <ol>${steps}</ol>
      <div class="reference-config"><div class="reference-config-heading">TARGET CONFIGURATION</div><div class="reference-config-grid">${controls}</div></div>
      <button class="primary-button apply-solution" data-action="apply-reference">Apply reference solution to sandbox&nbsp; →</button>
    </div>
  </section>`;
}

function renderLab() {
  if (!activeLab) return;
  const moduleIndex = modules.findIndex(module => module.labs.some(lab => lab.id === activeLab.id));
  const module = modules[moduleIndex];
  const currentLabNumber = module.labs.findIndex(lab => lab.id === activeLab.id) + 1;
  const completedLessons = new Set(progress.completed_lessons);
  const lessonTags = activeLab.lessons.map(lesson => `<span class="lesson-tag ${completedLessons.has(lesson) ? "done" : ""}">${escapeHtml(lesson)}</span>`).join("");
  const allLessonsReviewed = activeLab.lessons.every(lesson => completedLessons.has(lesson));
  document.querySelector("#breadcrumb").textContent = `${module.title} / Lab ${currentLabNumber}`;
  stage.innerHTML = `
    <div class="lab-overline"><span>MODULE ${String(moduleIndex + 1).padStart(2, "0")}</span><span class="path-slash">/</span><span>${escapeHtml(module.title.toUpperCase())}</span><span class="lab-overline-spacer"></span><span>LAB ${String(currentLabNumber).padStart(2, "0")} OF 03</span></div>
    <div class="lab-heading-row"><h1 class="lab-title">${escapeHtml(activeLab.title)}</h1><div class="lab-number"><strong>${activeLab.id.toUpperCase()}</strong></div></div>
    <p class="brief">${escapeHtml(activeLab.brief)}</p>
    <div class="lesson-tags"><span class="lesson-label">LESSONS IN THIS LAB</span>${lessonTags}</div>
    <div class="lab-layout">
      <section class="workspace-main" aria-label="Lab simulation workspace">
        <section class="flow-section">
          <div class="section-top"><span class="section-kicker">ARCHITECTURE MAP</span><span class="diagram-caption">LIVE REQUEST PATH <i class="status-dot"></i></span></div>
          <div class="diagram-frame"><div class="diagram-axis"><span>CLIENT</span><span>YOUR SYSTEM</span><span>DATA / OUTPUT</span></div><div class="flow-diagram">${diagramMarkup()}</div><div class="diagram-legend"><span><i class="legend-request"></i> request flow</span><span><i class="legend-service"></i> system component</span><span class="diagram-id">${activeLab.id.toUpperCase()} / TOPOLOGY</span></div></div>
        </section>
        <section class="panel results-panel">
          <div class="panel-heading"><div><span class="section-kicker">SYSTEM TELEMETRY</span><h2>Live system signals</h2></div><span class="result-state" id="result-state"><i></i><span>SIMULATING</span></span></div>
          <p class="sla-copy">SLA target · ≥ ${formatNumber(activeLab.sla.min_qps)} QPS &nbsp;·&nbsp; p99 ≤ ${formatNumber(activeLab.sla.max_p99_ms)} ms &nbsp;·&nbsp; errors ≤ ${formatNumber(activeLab.sla.max_error_percent, 1)}%</p>
          <div class="metrics-grid">
            <div class="metric-card"><div class="metric-label">THROUGHPUT <span>QPS</span></div><div class="metric-value" id="metric-qps">—</div><div class="metric-meter"><i id="meter-qps"></i></div></div>
            <div class="metric-card"><div class="metric-label">P50 LATENCY <span>MS</span></div><div class="metric-value" id="metric-p50">—</div><div class="metric-meter"><i id="meter-p50"></i></div></div>
            <div class="metric-card"><div class="metric-label">P99 LATENCY <span>MS</span></div><div class="metric-value" id="metric-p99">—</div><div class="metric-meter"><i id="meter-p99"></i></div></div>
            <div class="metric-card"><div class="metric-label">ERROR RATE <span>%</span></div><div class="metric-value" id="metric-errors">—</div><div class="metric-meter"><i id="meter-errors"></i></div></div>
          </div>
          <div class="quality-row"><span class="quality-copy">Architecture score &nbsp;<strong id="metric-quality">—</strong></span><span class="quality-track"><i id="meter-quality"></i></span></div>
          <div class="sla-targets"><span>QPS <strong>≥ ${formatNumber(activeLab.sla.min_qps)}</strong></span><span>P99 <strong>≤ ${formatNumber(activeLab.sla.max_p99_ms)} ms</strong></span><span>ERRORS <strong>≤ ${formatNumber(activeLab.sla.max_error_percent, 1)}%</strong></span></div>
        </section>
      </section>
      <aside class="context-panel" aria-label="Lab controls and solution">
        <section class="panel sandbox">
          <div class="panel-heading"><div><span class="section-kicker">TUNE THE SYSTEM</span><h2>Sandbox controls</h2></div><span class="panel-code">RUST</span></div>
          <p class="panel-subtitle">Change a parameter to rerun the deterministic simulation.</p>
          <div class="controls">${activeLab.parameters.map(controlMarkup).join("")}</div>
          <div class="sandbox-actions"><button class="primary-button" data-action="run">Run simulation&nbsp; →</button><button class="secondary-button" data-action="reset">Reset</button></div>
        </section>
        ${solutionMarkup()}
        <button class="lesson-review ${allLessonsReviewed ? "is-done" : ""}" data-action="review-lessons">${allLessonsReviewed ? "✓" : "○"} &nbsp; ${allLessonsReviewed ? "Lessons reviewed" : "Mark lessons reviewed"}</button>
      </aside>
    </div>`;
  renderSidebar();
  if (activeResult) updateMetrics(activeResult);
  else simulate(false);
}

function updateMetrics(result) {
  activeResult = result;
  const state = document.querySelector("#result-state");
  if (!state) return;
  state.classList.toggle("pass", result.sla_passed);
  state.querySelector("span").textContent = result.sla_passed ? "SLA PASS" : "SLA AT RISK";
  const values = [
    ["qps", result.qps, 1400, false],
    ["p50", result.p50_ms, 300, true],
    ["p99", result.p99_ms, 1000, true],
    ["errors", result.error_percent, 10, true],
  ];
  for (const [key, value, scale, inverse] of values) {
    const output = document.querySelector(`#metric-${key}`);
    const meter = document.querySelector(`#meter-${key}`);
    if (!output || !meter) continue;
    output.textContent = formatNumber(value, key === "errors" ? 2 : 0);
    const ratio = Math.max(0, Math.min(1, inverse ? 1 - value / scale : value / scale));
    meter.style.width = `${ratio * 100}%`;
  }
  const score = Math.round(result.quality * 100);
  document.querySelector("#metric-quality").textContent = `${score}/100`;
  document.querySelector("#meter-quality").style.width = `${score}%`;
}

function showSimulationError(message) {
  const state = document.querySelector("#result-state");
  if (state) {
    state.classList.remove("pass");
    state.querySelector("span").textContent = "ENGINE UNAVAILABLE";
  }
  const status = document.querySelector("#metric-quality");
  if (status) status.textContent = "retry";
  console.error(message);
}

async function simulate(countAttempt = false) {
  if (!activeLab) return;
  const labId = activeLab.id;
  try {
    const response = await fetch(`/api/simulate/${encodeURIComponent(labId)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ config }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "The simulation could not run.");
    if (activeLab?.id !== labId) return;
    updateMetrics(result);
    const old = labRecord(labId);
    const score = Math.round(result.quality * 100);
    progress.practice_labs[labId] = {
      ...old,
      completed: old.completed || result.sla_passed,
      best_score: Math.max(old.best_score || 0, score),
      attempts: (old.attempts || 0) + (countAttempt ? 1 : 0),
      saved_config: { ...config },
    };
    saveProgress();
  } catch (problem) {
    showSimulationError(problem.message);
  }
}

function chooseLab(lab) {
  activeLab = lab;
  expandedModuleId = modules.find(module => module.labs.some(item => item.id === lab.id))?.id ?? null;
  activeResult = null;
  const saved = labRecord(lab.id).saved_config;
  config = { ...(saved || lab.initial_config) };
  renderLab();
}

function flash(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("visible"), 2400);
}

function setBackupMessage(message, isError = false) {
  backupStatus.textContent = message;
  backupStatus.classList.toggle("error", isError);
}

function openBackupDialog() {
  setBackupMessage(progressStorageAvailable
    ? "Progress is saved only in this browser. Export a file to move it elsewhere."
    : "Browser storage is unavailable; progress may be lost when this page closes.", !progressStorageAvailable);
  dialog.showModal();
}

function exportProgress() {
  try {
    const blob = new Blob([serializeProgressBackup(progress)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `system-design-progress-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupMessage("Backup downloaded. Keep the file somewhere safe to restore it later.");
  } catch (problem) {
    setBackupMessage(problem.message || "The progress backup could not be created.", true);
  }
}

function importProgress() {
  backupFile.click();
}

async function readProgressBackup(event) {
  const file = event.target.files?.[0];
  backupFile.value = "";
  if (!file) return;
  if (file.size > 1_000_000) {
    setBackupMessage("This backup file is too large.", true);
    return;
  }
  try {
    const imported = parseProgressBackup(await file.text(), modules);
    const merged = mergeProgress(progress, imported);
    const saved = saveProgress(merged);
    renderSidebar();
    renderLab();
    setBackupMessage(saved
      ? "Backup imported and merged with this browser’s progress."
      : "Backup imported for this session, but browser storage is unavailable.", !saved);
  } catch (problem) {
    setBackupMessage(problem.message || "The progress backup could not be imported.", true);
  }
}

function handleClick(event) {
  const button = event.target.closest("button[data-action], button[data-module-toggle], button[data-lab-id]");
  if (!button) return;
  if (button.dataset.labId) {
    const lab = modules.flatMap(module => module.labs).find(item => item.id === button.dataset.labId);
    if (lab) chooseLab(lab);
    return;
  }
  if (button.dataset.moduleToggle) {
    expandedModuleId = expandedModuleId === button.dataset.moduleToggle ? null : button.dataset.moduleToggle;
    renderSidebar();
    return;
  }
  switch (button.dataset.action) {
    case "open-backup": openBackupDialog(); break;
    case "export-progress": exportProgress(); break;
    case "import-progress": importProgress(); break;
    case "run": simulate(true); break;
    case "reset": config = { ...activeLab.initial_config }; activeResult = null; renderLab(); simulate(true); break;
    case "apply-reference": config = { ...activeLab.reference_config }; activeResult = null; renderLab(); simulate(true); break;
    case "toggle-solution": {
      const record = labRecord(activeLab.id);
      progress.practice_labs[activeLab.id] = { ...record, solution_viewed: !record.solution_viewed };
      saveProgress();
      renderLab();
      break;
    }
    case "review-lessons": {
      progress.completed_lessons = [...new Set([...progress.completed_lessons, ...activeLab.lessons])];
      saveProgress();
      renderLab();
      break;
    }
  }
}

function handleInput(event) {
  const input = event.target.closest("[data-param]");
  if (!input) return;
  config[input.dataset.param] = input.type === "checkbox" ? (input.checked ? 1 : 0) : Number(input.value);
  const output = document.querySelector(`#value-${CSS.escape(input.dataset.param)}`);
  const parameter = activeLab.parameters.find(item => item.key === input.dataset.param);
  if (output && parameter) output.textContent = `${formatNumber(config[input.dataset.param])} ${parameter.unit}`;
  clearTimeout(simulationTimer);
  simulationTimer = setTimeout(() => simulate(true), 130);
}

async function boot() {
  try {
    const response = await fetch("/api/modules");
    if (!response.ok) throw new Error("Curriculum API returned an error.");
    modules = await response.json();
    activeLab = modules[0]?.labs[0] || null;
    expandedModuleId = modules[0]?.id || null;
    renderSidebar();
    renderLab();
    if (!progressStorageAvailable) flash("Browser storage is unavailable; progress may not persist.");
  } catch (problem) {
    stage.innerHTML = `<section class="empty-error"><h1>Workspace unavailable</h1><p>${escapeHtml(problem.message)}<br />Start the Rust application with <code>cargo run -p practice-server</code>, then refresh this page.</p></section>`;
  }
}

document.addEventListener("click", handleClick);
document.addEventListener("input", handleInput);
backupFile.addEventListener("change", readProgressBackup);
dialog.addEventListener("click", event => {
  if (event.target === dialog) dialog.close();
});
boot();
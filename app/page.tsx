"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import { emptyProgress, LabProgress, parseProgressBackup, Progress, serializeProgressBackup } from "@/lib/progress";

type Parameter = {
  key: string;
  label: string;
  description: string;
  unit: string;
  min: number;
  max: number;
  step: number;
};

type Lab = {
  id: string;
  title: string;
  brief: string;
  lessons: string[];
  diagram: { label: string }[];
  parameters: Parameter[];
  initial_config: Record<string, number>;
  reference_config: Record<string, number>;
  solution_steps: string[];
  sla: { min_qps: number; max_p99_ms: number; max_error_percent: number };
};

type Module = { id: string; title: string; labs: Lab[] };

type Result = {
  qps: number;
  p50_ms: number;
  p99_ms: number;
  error_percent: number;
  quality: number;
  sla_passed: boolean;
};

const STORAGE_KEY = "system-design-practice.progress.v1";
const blankRecord = (): LabProgress => ({
  completed: false,
  best_score: 0,
  attempts: 0,
  saved_config: null,
  solution_viewed: false,
});

export default function PracticePage() {
  const [modules, setModules] = useState<Module[]>([]);
  const [activeLab, setActiveLab] = useState<Lab | null>(null);
  const [expandedModule, setExpandedModule] = useState<string | null>(null);
  const [config, setConfig] = useState<Record<string, number>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<Progress>(emptyProgress);
  const [error, setError] = useState("");
  const [backupMessage, setBackupMessage] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const simulationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) setProgress(JSON.parse(stored));
    } catch {}
    fetch("/api/modules")
      .then(response => {
        if (!response.ok) throw new Error("Curriculum API returned an error.");
        return response.json();
      })
      .then((data: Module[]) => {
        setModules(data);
        if (data[0]?.labs[0]) {
          setActiveLab(data[0].labs[0]);
          setConfig(data[0].labs[0].initial_config);
          setExpandedModule(data[0].id);
        }
      })
      .catch(problem => setError(problem.message));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {}
  }, [progress]);

  const moduleIndex = useMemo(
    () => modules.findIndex(module => module.labs.some(lab => lab.id === activeLab?.id)),
    [modules, activeLab],
  );
  const module = moduleIndex >= 0 ? modules[moduleIndex] : null;
  const labIndex = module?.labs.findIndex(lab => lab.id === activeLab?.id) ?? -1;

  const recordFor = (labId: string) => progress.practice_labs[labId] ?? blankRecord();

  function chooseLab(lab: Lab) {
    setActiveLab(lab);
    setExpandedModule(modules.find(item => item.labs.some(candidate => candidate.id === lab.id))?.id ?? null);
    const saved = recordFor(lab.id).saved_config;
    setConfig(saved ? { ...saved } : { ...lab.initial_config });
    setResult(null);
  }

  async function runSimulation(countAttempt = true) {
    if (!activeLab) return;
    try {
      const response = await fetch(`/api/simulate/${encodeURIComponent(activeLab.id)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ config }),
      });
      const next = await response.json();
      if (!response.ok) throw new Error(next.error || "The simulation could not run.");
      setResult(next);
      setProgress(current => {
        const old = current.practice_labs[activeLab.id] ?? blankRecord();
        const score = Math.round(next.quality * 100);
        return {
          ...current,
          practice_labs: {
            ...current.practice_labs,
            [activeLab.id]: {
              ...old,
              completed: old.completed || next.sla_passed,
              best_score: Math.max(old.best_score, score),
              attempts: old.attempts + (countAttempt ? 1 : 0),
              saved_config: { ...config },
            },
          },
        };
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The simulation could not run.");
    }
  }

  useEffect(() => {
    if (!activeLab) return;
    if (result === null) runSimulation(false);
    // Config changes trigger a debounced rerun.
  }, [activeLab?.id]);

  function updateParameter(parameter: Parameter, value: string, checked?: boolean) {
    const nextValue = parameter.unit === "on/off" ? (checked ? 1 : 0) : Number(value);
    const next = { ...config, [parameter.key]: nextValue };
    setConfig(next);
    if (simulationTimer.current) clearTimeout(simulationTimer.current);
    simulationTimer.current = setTimeout(() => runSimulation(true), 130);
  }

  function resetLab(reference = false) {
    if (!activeLab) return;
    setConfig(reference ? { ...activeLab.reference_config } : { ...activeLab.initial_config });
    setResult(null);
    setTimeout(() => runSimulation(true), 0);
  }

  function toggleSolution() {
    if (!activeLab) return;
    const old = recordFor(activeLab.id);
    setProgress(current => ({
      ...current,
      practice_labs: {
        ...current.practice_labs,
        [activeLab.id]: { ...old, solution_viewed: !old.solution_viewed },
      },
    }));
  }

  function reviewLessons() {
    if (!activeLab) return;
    setProgress(current => ({
      ...current,
      completed_lessons: [...new Set([...current.completed_lessons, ...activeLab.lessons])],
    }));
  }

  function exportProgress() {
    const blob = new Blob([serializeProgressBackup(progress)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `system-design-progress-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setBackupMessage("Backup downloaded.");
  }

  async function importProgress(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const imported = parseProgressBackup(await file.text());
      setProgress(current => {
        const merged: Progress = {
          completed_lessons: [...new Set([...current.completed_lessons, ...imported.completed_lessons])],
          practice_labs: { ...current.practice_labs },
        };
        for (const [id, incoming] of Object.entries(imported.practice_labs)) {
          const local = merged.practice_labs[id] ?? blankRecord();
          merged.practice_labs[id] = {
            completed: local.completed || incoming.completed,
            best_score: Math.max(local.best_score, incoming.best_score),
            attempts: Math.max(local.attempts, incoming.attempts),
            saved_config: incoming.best_score > local.best_score ? incoming.saved_config : local.saved_config ?? incoming.saved_config,
            solution_viewed: local.solution_viewed || incoming.solution_viewed,
          };
        }
        return merged;
      });
      setBackupMessage("Backup imported and merged.");
    } catch (problem) {
      setBackupMessage(problem instanceof Error ? problem.message : "Backup could not be imported.");
    }
  }

  const completedCount = Object.values(progress.practice_labs).filter(item => item.completed).length;
  const progressPercent = Math.round(completedCount / 27 * 100);

  if (error) {
    return <main className="errorPage"><h1>Workspace unavailable</h1><p>{error}</p><code>cargo run -p practice-server</code></main>;
  }

  if (!activeLab || !module) return <main className="loadingPage">Preparing the lab environment…</main>;

  const labRecord = recordFor(activeLab.id);
  const allLessonsReviewed = activeLab.lessons.every(lesson => progress.completed_lessons.includes(lesson));

  return (
    <>
      <header className="topbar">
        <a className="brand" href="/" aria-label="System Design Practice Suite home">
          <span className="brandMark"><i /><i /><i /></span>
          <span className="brandCopy"><strong>System Design</strong><small>PRACTICE SUITE</small></span>
        </a>
        <nav className="primaryNav" aria-label="Primary navigation"><a href="#practice" aria-current="page">Practice</a></nav>
        <div className="topbarActions">
          <span className="engineTag"><i /> RUST SIM ENGINE</span>
          <button className="backupButton" onClick={() => dialogRef.current?.showModal()}><span>Backup</span></button>
        </div>
      </header>

      <div className="appFrame" id="practice">
        <aside className="sidebar" aria-label="Course">
          <div className="sidebarHeading">
            <div><span className="eyebrow">YOUR COURSE</span><h2>Practice path</h2></div>
            <span className="courseCount">27 labs</span>
          </div>
          <nav className="moduleList" aria-label="Course modules">
            {modules.map((item, index) => {
              const finished = item.labs.filter(lab => recordFor(lab.id).completed).length;
              const expanded = expandedModule === item.id;
              const selected = item.labs.some(lab => lab.id === activeLab.id);
              return (
                <section className="moduleGroup" key={item.id}>
                  <button
                    className={`moduleButton ${selected ? "active" : ""} ${expanded ? "expanded" : ""}`}
                    aria-expanded={expanded}
                    onClick={() => setExpandedModule(expanded ? null : item.id)}
                  >
                    <span className="moduleNumber">{String(index + 1).padStart(2, "0")}</span>
                    <span className="moduleCopy"><strong>{item.title}</strong><i><b style={{ width: `${finished / 3 * 100}%` }} /></i></span>
                    <span className="moduleCount">{finished}/3</span><span>{expanded ? "−" : "+"}</span>
                  </button>
                  {expanded && (
                    <nav className="moduleLabs" aria-label={`${item.title} labs`}>
                      {item.labs.map((lab, labNumber) => {
                        const complete = recordFor(lab.id).completed;
                        return (
                          <button
                            key={lab.id}
                            className={`labNavItem ${lab.id === activeLab.id ? "active" : ""}`}
                            onClick={() => chooseLab(lab)}
                          >
                            <span>{complete ? "✓" : String(labNumber + 1).padStart(2, "0")}</span>
                            <strong>{lab.title}</strong>
                          </button>
                        );
                      })}
                    </nav>
                  )}
                </section>
              );
            })}
          </nav>
          <div className="sidebarFooter">
            <div className="progressHeading"><span>COURSE PROGRESS</span><strong>{progressPercent}%</strong></div>
            <div className="progressTrack"><i style={{ width: `${progressPercent}%` }} /></div>
            <p>{completedCount} of 27 labs complete</p>
            <span className="savedStatus"><i /> SAVED IN THIS BROWSER</span>
          </div>
        </aside>

        <main className="mainArea">
          <div className="breadcrumb"><span>LEARNING PATH</span><i>/</i><strong>{module.title} / Lab {labIndex + 1}</strong></div>
          <div className="stage">
            <div className="labOverline">
              <span>MODULE {String(moduleIndex + 1).padStart(2, "0")}</span><i>/</i><span>{module.title.toUpperCase()}</span>
              <b /> <span>LAB {String(labIndex + 1).padStart(2, "0")} OF 03</span>
            </div>
            <div className="labHeading"><h1>{activeLab.title}</h1><span>{activeLab.id.toUpperCase()}</span></div>
            <p className="brief">{activeLab.brief}</p>

            <div className="lessonTags">
              <span>LESSONS IN THIS LAB</span>
              {activeLab.lessons.map(lesson => (
                <b className={progress.completed_lessons.includes(lesson) ? "done" : ""} key={lesson}>{lesson}</b>
              ))}
            </div>

            <div className="labLayout">
              <section className="workspaceMain">
                <section className="flowSection">
                  <div className="sectionTop"><span>ARCHITECTURE MAP</span><span>LIVE REQUEST PATH <i /></span></div>
                  <div className="diagram">
                    <div className="diagramAxis"><span>CLIENT</span><span>YOUR SYSTEM</span><span>DATA / OUTPUT</span></div>
                    <div className="flowDiagram">
                      {activeLab.diagram.map((node, index) => (
                        <div className="flowNodeWrap" key={`${node.label}-${index}`}>
                          <div className="flowNode"><span>{["↗", "▤", "◈", "⌁"][index % 4]}</span><strong>{node.label}</strong></div>
                          {index < activeLab.diagram.length - 1 && <i className="flowArrow">→</i>}
                        </div>
                      ))}
                    </div>
                    <div className="diagramLegend"><span><i /> request flow</span><span><i /> system component</span><b>{activeLab.id.toUpperCase()} / TOPOLOGY</b></div>
                  </div>
                </section>

                <section className="resultsPanel panel">
                  <div className="panelHeading">
                    <div><span>SYSTEM TELEMETRY</span><h2>Live system signals</h2></div>
                    <strong className={result?.sla_passed ? "pass" : ""}>{result ? (result.sla_passed ? "SLA PASS" : "SLA AT RISK") : "SIMULATING"}</strong>
                  </div>
                  <p className="slaCopy">SLA target · ≥ {activeLab.sla.min_qps} QPS · p99 ≤ {activeLab.sla.max_p99_ms} ms · errors ≤ {activeLab.sla.max_error_percent}%</p>
                  <div className="metricsGrid">
                    {[
                      ["THROUGHPUT", "QPS", result?.qps],
                      ["P50 LATENCY", "MS", result?.p50_ms],
                      ["P99 LATENCY", "MS", result?.p99_ms],
                      ["ERROR RATE", "%", result?.error_percent],
                    ].map(([label, unit, value]) => (
                      <div className="metricCard" key={String(label)}>
                        <div><span>{label}</span><small>{unit}</small></div>
                        <strong>{value == null ? "—" : Number(value).toLocaleString(undefined, { maximumFractionDigits: unit === "%" ? 2 : 0 })}</strong>
                        <i><b /></i>
                      </div>
                    ))}
                  </div>
                  <div className="qualityRow">
                    <span>Architecture score <strong>{result ? `${Math.round(result.quality * 100)}/100` : "—"}</strong></span>
                    <i><b style={{ width: `${result ? result.quality * 100 : 0}%` }} /></i>
                  </div>
                </section>
              </section>

              <aside className="contextPanel">
                <section className="sandbox panel">
                  <div className="panelHeading"><div><span>TUNE THE SYSTEM</span><h2>Sandbox controls</h2></div><b>RUST</b></div>
                  <p>Change a parameter to rerun the deterministic simulation.</p>
                  {activeLab.parameters.map(parameter => (
                    <div className="controlRow" key={parameter.key}>
                      {parameter.unit === "on/off" ? (
                        <div className="switchRow">
                          <div><label>{parameter.label}</label><small>{parameter.description}</small></div>
                          <input
                            type="checkbox"
                            className="switchInput"
                            checked={(config[parameter.key] ?? 0) >= 0.5}
                            onChange={event => updateParameter(parameter, "", event.target.checked)}
                            aria-label={parameter.label}
                          />
                        </div>
                      ) : (
                        <>
                          <div className="controlLabel"><label>{parameter.label}</label><strong>{config[parameter.key] ?? activeLab.initial_config[parameter.key]} {parameter.unit}</strong></div>
                          <small>{parameter.description}</small>
                          <div className="rangeLine">
                            <span>{parameter.min}</span>
                            <input
                              type="range"
                              min={parameter.min}
                              max={parameter.max}
                              step={parameter.step}
                              value={config[parameter.key] ?? activeLab.initial_config[parameter.key]}
                              onChange={event => updateParameter(parameter, event.target.value)}
                              aria-label={parameter.label}
                            />
                            <span>{parameter.max}</span>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                  <div className="sandboxActions">
                    <button className="primaryButton" onClick={() => runSimulation(true)}>Run simulation <span>→</span></button>
                    <button className="secondaryButton" onClick={() => resetLab(false)}>Reset</button>
                  </div>
                </section>

                <section className={`solutionCard panel ${labRecord.solution_viewed ? "open" : ""}`}>
                  <button className="solutionToggle" onClick={toggleSolution} aria-expanded={labRecord.solution_viewed}>
                    <span>⌘</span><span><strong>Inspect reference solution</strong><small>Reasoning, trade-offs & target values</small></span><b>⌄</b>
                  </button>
                  {labRecord.solution_viewed && (
                    <div className="solutionBody">
                      <ol>{activeLab.solution_steps.map(step => <li key={step}>{step}</li>)}</ol>
                      <div className="referenceConfig">
                        <span>TARGET CONFIGURATION</span>
                        {activeLab.parameters.map(parameter => (
                          <div key={parameter.key}><small>{parameter.label}</small><strong>{activeLab.reference_config[parameter.key]} {parameter.unit === "on/off" ? (activeLab.reference_config[parameter.key] ? "ON" : "OFF") : parameter.unit}</strong></div>
                        ))}
                      </div>
                      <button className="primaryButton applyButton" onClick={() => resetLab(true)}>Apply reference solution <span>→</span></button>
                    </div>
                  )}
                </section>

                <button className={`lessonReview ${allLessonsReviewed ? "done" : ""}`} onClick={reviewLessons}>
                  {allLessonsReviewed ? "✓" : "○"} &nbsp; {allLessonsReviewed ? "Lessons reviewed" : "Mark lessons reviewed"}
                </button>
              </aside>
            </div>
          </div>
          <footer className="pageFooter"><span>DESIGNED TO THINK IN SYSTEMS</span><span>DETERMINISTIC SIMULATIONS · PROGRESS STAYS YOURS</span></footer>
        </main>
      </div>

      <dialog ref={dialogRef} className="backupDialog">
        <button className="dialogClose" onClick={() => dialogRef.current?.close()} aria-label="Close">×</button>
        <div className="dialogKicker"><span>BROWSER-LOCAL PROGRESS</span><span>⌑</span></div>
        <h2>Keep your progress portable.</h2>
        <p>Progress stays in this browser. Export a backup to move it to another device.</p>
        <div className="backupNotice"><span>i</span><p>Imports are validated and merged with your current progress.</p></div>
        <div className="backupActions">
          <button onClick={exportProgress}>Export backup <span>↓</span></button>
          <button onClick={() => fileRef.current?.click()}>Import backup <span>↑</span></button>
        </div>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={importProgress} />
        <div className="backupStatus" role="status">{backupMessage}</div>
      </dialog>
    </>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import type { DirectoryAgent, EnrichedAgentStep, TelemetrySummary } from "../telemetry/agentSimulation";
import { answerAgentQuestion, buildFiftyAgentDirectory } from "../telemetry/agentSimulation";
import { isTelemetryStale } from "../telemetry/quotaAndFreshness";
import { buildDispatchIdempotencyKey, createHubClient, HubApiError, type TaskDispatchChannel } from "../api/hubClient";
import { runAgentDemoSimulation, type AgentSandboxPreset, type AgentSandboxRun } from "../api/agentDemoAdapter";
import type { ExecEdge } from "./ExecutiveResultCard";
import { Activity, Bot, Check, ChevronDown, ChevronUp, Clock, Coins, Copy, Cpu, Search, Send, ShieldAlert, Sparkles } from "lucide-react";

const QUICK_QUESTIONS = [
  "\u00bfQu\u00e9 hiciste en esta corrida?",
  "\u00bfPor qu\u00e9 hubo respaldo o pausa?",
  "\u00bfCu\u00e1ntos tokens consumiste?",
];

const STATUS_ORDER: Record<DirectoryAgent["status"], number> = {
  activo: 0,
  respaldo: 1,
  pausa: 2,
  espera: 3,
};

export function AgentRosterDrawer({
  steps,
  edges,
  telemetry,
  isReplaying,
  replayCount,
  hubClient,
}: {
  steps: EnrichedAgentStep[];
  edges: ExecEdge[];
  telemetry: TelemetrySummary;
  isReplaying: boolean;
  replayCount: number;
  hubClient?: ReturnType<typeof createHubClient>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [statusFilter, setStatusFilter] = useState<"todos" | DirectoryAgent["status"]>("todos");
  const [selectedId, setSelectedId] = useState<string>("router");
  const [question, setQuestion] = useState(QUICK_QUESTIONS[0]);
  const [messages, setMessages] = useState<Array<{ role: "user" | "agent"; text: string }>>([]);
  const [userPickedAgent, setUserPickedAgent] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const [dispatchChannel, setDispatchChannel] = useState<TaskDispatchChannel>("bitrix");
  const [externalRef, setExternalRef] = useState("");
  const [activeTaskId, setActiveTaskId] = useState("");
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [dispatchTab, setDispatchTab] = useState<"assign" | "manage">("assign");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [dispatchStatus, setDispatchStatus] = useState<{ kind: "ok" | "dup" | "err"; label: string; detail?: string; keyHint?: string } | null>(null);
  const activeDispatchKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const [lastRetryAction, setLastRetryAction] = useState<"assign" | "reassign" | "cancel" | null>(null);
  const [panelMode, setPanelMode] = useState<"assign" | "sandbox">("assign");
  const [sandboxPreset, setSandboxPreset] = useState<AgentSandboxPreset>("triage");
  const [sandboxPrompt, setSandboxPrompt] = useState("");
  const [sandboxRunsByAgent, setSandboxRunsByAgent] = useState<Record<string, AgentSandboxRun>>({});

  function formatKeyHint(key: string): string {
    if (key.length <= 14) return key;
    return `${key.slice(0, 8)}\u2026${key.slice(-5)}`;
  }

  function handleRunIsolatedTest() {
    if (!selectedAgent) return;
    const run = runAgentDemoSimulation({
      agentId: selectedAgent.id,
      agentName: selectedAgent.name,
      area: selectedAgent.area,
      status: selectedAgent.status,
      preset: sandboxPreset,
      customPrompt: sandboxPrompt,
    });
    setSandboxRunsByAgent((prev) => ({ ...prev, [selectedAgent.id]: run }));
  }

  function getOrCreateDispatchKey(action: "assign" | "reassign" | "cancel", scopeKey: string): string {
    const signature = `${action}:${scopeKey}`;
    if (activeDispatchKeyRef.current?.signature === signature) {
      return activeDispatchKeyRef.current.key;
    }
    const key = buildDispatchIdempotencyKey(action, scopeKey);
    activeDispatchKeyRef.current = { signature, key };
    return key;
  }

  async function handleAssignTask() {
    if (!hubClient) {
      setDispatchStatus({ kind: "err", label: "Sin conexion", detail: "Cliente HTTP no conectado." });
      return;
    }
    const ref = externalRef.trim();
    if (!ref) {
      setDispatchStatus({ kind: "err", label: "Falta referencia", detail: "Ingresa un ticket, deal o chat ID." });
      return;
    }
    const key = getOrCreateDispatchKey("assign", `${dispatchChannel}:${ref}:${selectedId}`);
    setDispatchBusy(true);
    setDispatchStatus(null);
    setConfirmCancel(false);
    try {
      const res = await hubClient.assignTask({
        channel: dispatchChannel,
        externalRef: ref,
        targetAgentId: selectedId,
        idempotencyKey: key,
      });
      setActiveTaskId(res.taskId);
      activeDispatchKeyRef.current = null;
      setLastRetryAction(null);
      setDispatchTab("manage");
      setDispatchStatus({
        kind: res.duplicate ? "dup" : "ok",
        label: res.duplicate ? "Duplicado" : "Asignada",
        detail: `taskId: ${res.taskId} (${res.status})`,
      });
    } catch (err) {
      const msg = err instanceof HubApiError ? err.message : "Error al asignar tarea";
      setDispatchStatus({
        kind: "err",
        label: "Error · reintentar",
        detail: msg,
        keyHint: formatKeyHint(key),
      });
    } finally {
      setDispatchBusy(false);
    }
  }

  async function handleReassignTask() {
    if (!hubClient) {
      setDispatchStatus({ kind: "err", label: "Sin conexion", detail: "Cliente HTTP no conectado." });
      return;
    }
    const taskId = activeTaskId.trim();
    const toAgentId = reassignTargetId.trim();
    if (!taskId || !toAgentId) {
      setDispatchStatus({ kind: "err", label: "Faltan datos", detail: "Indica el taskId activo y el agente destino." });
      return;
    }
    const key = getOrCreateDispatchKey("reassign", `${taskId}:${toAgentId}`);
    setDispatchBusy(true);
    setDispatchStatus(null);
    setConfirmCancel(false);
    try {
      const res = await hubClient.reassignTask({
        taskId,
        fromAgentId: selectedId,
        toAgentId,
        idempotencyKey: key,
      });
      activeDispatchKeyRef.current = null;
      setLastRetryAction(null);
      setDispatchStatus({
        kind: res.duplicate ? "dup" : "ok",
        label: res.duplicate ? "Duplicado" : "Reasignada",
        detail: `Destino: ${res.assignedAgentId ?? toAgentId}`,
      });
    } catch (err) {
      const msg = err instanceof HubApiError ? err.message : "Error al reasignar tarea";
      setLastRetryAction("reassign");
      setDispatchStatus({
        kind: "err",
        label: "Error · reintentar",
        detail: msg,
        keyHint: formatKeyHint(key),
      });
    } finally {
      setDispatchBusy(false);
    }
  }

  async function handleCancelTask() {
    if (!hubClient) {
      setDispatchStatus({ kind: "err", label: "Sin conexion", detail: "Cliente HTTP no conectado." });
      return;
    }
    const taskId = activeTaskId.trim();
    if (!taskId) {
      setDispatchStatus({ kind: "err", label: "Falta taskId", detail: "Indica el taskId a cancelar." });
      return;
    }
    if (!confirmCancel) {
      setConfirmCancel(true);
      return;
    }
    const key = getOrCreateDispatchKey("cancel", taskId);
    setDispatchBusy(true);
    setDispatchStatus(null);
    setConfirmCancel(false);
    try {
      const res = await hubClient.cancelTask({ taskId, idempotencyKey: key });
      activeDispatchKeyRef.current = null;
      setLastRetryAction(null);
      setDispatchStatus({
        kind: res.duplicate ? "dup" : "ok",
        label: res.duplicate ? "Duplicado" : "Cancelada",
        detail: `taskId: ${res.taskId}`,
      });
    } catch (err) {
      const msg = err instanceof HubApiError ? err.message : "Error al cancelar tarea";
      setLastRetryAction("cancel");
      setDispatchStatus({
        kind: "err",
        label: "Error · reintentar",
        detail: msg,
        keyHint: formatKeyHint(key),
      });
    } finally {
      setDispatchBusy(false);
    }
  }

  const directory = useMemo(() => buildFiftyAgentDirectory(steps, edges), [steps, edges]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return directory
      .filter((a) => {
        const matchesStatus = statusFilter === "todos" || a.status === statusFilter;
        const matchesQuery =
          !q ||
          a.name.toLowerCase().includes(q) ||
          a.area.toLowerCase().includes(q) ||
          a.id.toLowerCase().includes(q);
        return matchesStatus && matchesQuery;
      })
      .sort((a, b) => {
        if (a.isLiveStep !== b.isLiveStep) return a.isLiveStep ? -1 : 1;
        const orderDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        if (orderDiff !== 0) return orderDiff;
        return a.id.localeCompare(b.id);
      });
  }, [directory, query, statusFilter]);

  const activeStepsKey = steps.map((s) => `${s.agentId}:${s.status}`).join("|");
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (userPickedAgent) return;
    const firstLive = directory.find((a) => a.isLiveStep);
    if (firstLive) {
      setSelectedId(firstLive.rosterKey ?? firstLive.id);
    }
  }, [activeStepsKey, directory, userPickedAgent]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length, selectedId]);

  const liveAgentsCount = useMemo(() => directory.filter((a) => a.isLiveStep).length, [directory]);
  const selectedAgent =
    directory.find((a) => (a.rosterKey ?? a.id) === selectedId) ??
    directory.find((a) => a.id === selectedId) ??
    filtered.find((a) => a.isLiveStep) ??
    filtered[0] ??
    directory[0];

  function ask(text: string) {
    if (!selectedAgent || !text.trim()) return;
    const reply = answerAgentQuestion(selectedAgent, text);
    setMessages((prev) => [
      ...prev.slice(-6),
      { role: "user", text: text.trim() },
      { role: "agent", text: reply },
    ]);
  }

  return (
    <section className="card exec-telemetry-panel" aria-label="Telemetr\u00eda y directorio de agentes">
      <div className="exec-top-bar">
        <div>
          <h3 className="exec-title-icon"><Sparkles size={17} /> Consumo y actividad del equipo</h3>
          <p className="muted">
            {telemetry.source === "real" ? "Dato reportado" : "Estimado para demo"}
            {" \u00b7 "}
            {isReplaying
              ? `Reproduciendo paso ${replayCount} de ${steps.length}`
              : "Sincronizado con la \u00faltima corrida"}
          </p>
        </div>
        <div className="exec-actions">
          <span className="exec-kpi">Modo: {telemetry.source === "real" ? "Live" : "Simulación de guardia"}</span>
          <span className="exec-kpi"><Activity size={13} /> Activos: {liveAgentsCount}</span>
          <span className="exec-kpi"><Cpu size={13} /> Tokens: {telemetry.totalTokens.toLocaleString()}</span>
          <span className="exec-kpi"><Coins size={13} /> Costo est.: ${telemetry.estimatedCostUsd.toFixed(4)}</span>
        <div className="token-budget-wrap" aria-label="Presupuesto estimado de tokens" title={`Consumo: ${telemetry.totalTokens.toLocaleString()} / 12,000 tokens`}>
          <div className="token-budget-meta"><span>Presupuesto demo</span><span>{telemetry.totalTokens.toLocaleString()} / 12,000</span></div>
          <div className="token-budget-track">
            <div className="token-budget-fill" style={{ width: `${Math.min(100, Math.round((telemetry.totalTokens / 12000) * 100))}%` }} />
          </div>
        </div>
          <button type="button" className="secondary" onClick={() => setOpen((v) => !v)}>
            {open ? <><ChevronUp size={15} /> Ocultar 50 agentes</> : <><Bot size={15} /> Ver 50 agentes <ChevronDown size={15} /></>}
          </button>
        </div>
      </div>

      {open && steps.length === 0 && (
        <div className="exec-empty-run-banner">
          Aún no hay una corrida reciente. Ejecuta un escenario arriba para ver qué agentes participaron y su consumo estimado.
        </div>
      )}

      {open && (
        <div className="exec-roster-grid avioa-drawer-enter">
          <div className="exec-roster-list">
            <div className="exec-roster-filters">
              <input
                placeholder={"Buscar agente o \u00e1rea..."}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "todos" | DirectoryAgent["status"])}
              >
                <option value="todos">Todos (50)</option>
                <option value="activo">Activos</option>
                <option value="respaldo">Respaldo</option>
                <option value="pausa">Pausa</option>
                <option value="espera">En espera</option>
              </select>
        <div className="exec-filter-pills" role="group" aria-label="Filtrar agentes por estado">
          <button type="button" className={`exec-filter-pill ${statusFilter === "todos" ? "active" : ""}`} aria-pressed={statusFilter === "todos"} onClick={() => setStatusFilter("todos")}>Todos</button>
          <button type="button" className={`exec-filter-pill ${statusFilter === "activo" ? "active" : ""}`} aria-pressed={statusFilter === "activo"} onClick={() => setStatusFilter("activo")}>Activos</button>
          <button type="button" className={`exec-filter-pill ${statusFilter === "espera" ? "active" : ""}`} aria-pressed={statusFilter === "espera"} onClick={() => setStatusFilter("espera")}>Espera</button>
        </div>
            </div>

            <div className="exec-roster-items">
              {filtered.map((agent) => (
                <button
                  key={agent.rosterKey ?? agent.id}
                  type="button"
                  className={`exec-roster-item status-${agent.status} ${(agent.rosterKey ?? agent.id) === (selectedAgent?.rosterKey ?? selectedAgent?.id) ? "active" : ""}`}
                  onClick={() => {
                    setSelectedId(agent.rosterKey ?? agent.id);
                    setUserPickedAgent(true);
                    setMessages([]);
                  }}
                >
                  <div className="exec-roster-title">
                    <span className={`exec-dot dot-${agent.status}`} aria-hidden="true" />
                    <strong>{agent.name}</strong>
                  </div>
                  <span>{agent.area} {"\u00b7"} {agent.status}</span>
                  {(agent.activeTask?.channel || agent.weeklyQuota?.alertLevel === "critico" || agent.weeklyQuota?.alertLevel === "agotado") && (
                    <span className="exec-agent-badge">
                      {[agent.activeTask?.channel, agent.weeklyQuota?.alertLevel === "critico" || agent.weeklyQuota?.alertLevel === "agotado" ? agent.weeklyQuota.alertLevel : null].filter(Boolean).join(" \u00b7 ")}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {selectedAgent && (
            <div className="exec-agent-chat">
              <div className="exec-agent-head">
                <strong>{selectedAgent.name}</strong>
                <span className="exec-kpi">
                  {selectedAgent.area} {"\u00b7"} {selectedAgent.tokensUsed.toLocaleString()} tokens
                </span>
              </div>
              <p className="exec-agent-activity">{selectedAgent.lastActivity}</p>
                <div className="exec-agent-dispatch" aria-label="Ficha viva y accion directa del agente">
                  {(() => {
                    const quotaPct = selectedAgent.weeklyQuota ? Math.min(100, Math.max(0, Math.round(selectedAgent.weeklyQuota.usageRatio * 100))) : null;
                    const lastRun = sandboxRunsByAgent[selectedAgent.id] ?? null;
                    const effectiveTaskId = (activeTaskId || selectedAgent.activeTask?.taskId || "").trim();
                    return (
                      <>
                        <div className="exec-agent-livecard">
                          <div className="exec-agent-livecard-top">
                            <div className="exec-agent-livecard-badges">
                              <span className="exec-agent-badge is-area">{selectedAgent.area}</span>
                              <span className="exec-agent-badge is-state">{selectedAgent.status}</span>
                              <span className="exec-agent-badge is-sim">Demo</span>
                            </div>
                            <span className="exec-agent-quota">
                              {selectedAgent.tokensUsed.toLocaleString()} tok
                              {selectedAgent.weeklyQuota ? ` / ${selectedAgent.weeklyQuota.limitTokens.toLocaleString()}` : ""}
                            </span>
                          </div>
                          {quotaPct !== null && (
                            <div className="exec-quota-bar" aria-hidden="true">
                              <div className="exec-quota-bar-fill" style={{ width: `${quotaPct}%` }} />
                            </div>
                          )}
                          <p className="exec-agent-task">
                            {selectedAgent.activeTask
                              ? `Activo (${selectedAgent.activeTask.channel}): ${selectedAgent.activeTask.state}${selectedAgent.activeTask.externalRef ? ` · ${selectedAgent.activeTask.externalRef}` : ""}`
                              : `Ahora: ${selectedAgent.lastActivity}`}
                          </p>
                        </div>
                        <div className="exec-dispatch-head">
                          <span className="exec-dispatch-title">Direccion puntual</span>
                          <div className="exec-dispatch-tabs" role="tablist" aria-label="Modo de agente">
                            <button type="button" role="tab" aria-selected={panelMode === "assign"} className={panelMode === "assign" ? "is-active" : ""} onClick={() => { setPanelMode("assign"); setConfirmCancel(false); }}>Asignar</button>
                            <button type="button" role="tab" aria-selected={panelMode === "sandbox"} className={panelMode === "sandbox" ? "is-active" : ""} onClick={() => { setPanelMode("sandbox"); setConfirmCancel(false); }}>Probar</button>
                          </div>
                        </div>
                        {panelMode === "assign" ? (
                          <>
                            <div className="exec-dispatch-grid">
                              <label className="exec-dispatch-field"><span>Canal</span><select value={dispatchChannel} onChange={(e) => setDispatchChannel(e.target.value as TaskDispatchChannel)} disabled={dispatchBusy}><option value="bitrix">Bitrix</option><option value="telegram">Telegram</option></select></label>
                              <label className="exec-dispatch-field exec-dispatch-grow"><span>Referencia</span><input type="text" placeholder="Ticket, deal o chat ID" value={externalRef} onChange={(e) => setExternalRef(e.target.value)} disabled={dispatchBusy} /></label>
                              <button type="button" className="exec-dispatch-primary" onClick={handleAssignTask} disabled={dispatchBusy || !hubClient}>{dispatchBusy ? "Enviando..." : "Asignar"}</button>
                            </div>
                            {effectiveTaskId && (
                              <div className="exec-dispatch-grid" style={{ marginTop: 6 }}>
                                <label className="exec-dispatch-field exec-dispatch-grow"><span>Reasignar a</span><input type="text" placeholder="Ej. agente-04" value={reassignTargetId} onChange={(e) => setReassignTargetId(e.target.value)} disabled={dispatchBusy} /></label>
                                <div className="exec-dispatch-actions">
                                  <button type="button" onClick={handleReassignTask} disabled={dispatchBusy || !hubClient}>Reasignar</button>
                                  <button type="button" className={confirmCancel ? "exec-dispatch-danger" : ""} onClick={handleCancelTask} disabled={dispatchBusy || !hubClient}>{confirmCancel ? "¿Confirmar?" : "Cancelar"}</button>
                                </div>
                              </div>
                            )}
                            {dispatchStatus && (
                              <div className="exec-dispatch-status">
                                <span className={`exec-agent-badge is-${dispatchStatus.kind}`}>{dispatchStatus.label}</span>
                                {dispatchStatus.keyHint && <span className="exec-agent-meta">idemp: {dispatchStatus.keyHint}</span>}
                                {dispatchStatus.detail && <span className="exec-agent-meta" title={dispatchStatus.detail}>{dispatchStatus.detail}</span>}
                                {dispatchStatus.kind === "err" && lastRetryAction && (
                                  <button type="button" className="exec-dispatch-retry" disabled={dispatchBusy || !hubClient} onClick={() => { if (lastRetryAction === "assign") void handleAssignTask(); else if (lastRetryAction === "reassign") void handleReassignTask(); else void handleCancelTask(); }}>Reintentar</button>
                                )}
                              </div>
                            )}
                          </>
                        ) : (
                          <>
                            <div className="exec-dispatch-grid">
                              <label className="exec-dispatch-field"><span>Escenario</span><select value={sandboxPreset} onChange={(e) => setSandboxPreset(e.target.value as AgentSandboxPreset)}><option value="triage">Triaje</option><option value="followup">Seguimiento</option><option value="escalation">Escalamiento</option></select></label>
                              <label className="exec-dispatch-field exec-dispatch-grow"><span>Caso puntual</span><input type="text" placeholder="Opcional · aislado" value={sandboxPrompt} onChange={(e) => setSandboxPrompt(e.target.value)} /></label>
                              <button type="button" className="exec-dispatch-primary" onClick={handleRunIsolatedTest}>Probar agente</button>
                            </div>
                            {lastRun && (
                              <div className="exec-dispatch-status">
                                <span className="exec-agent-badge is-sim">Simulacion · {lastRun.route}</span>
                                <span className="exec-agent-meta">{lastRun.totalTokens} tok ({lastRun.promptTokens}p/{lastRun.completionTokens}c) · {lastRun.latencyMs} ms · conf {Math.round(lastRun.confidence * 100)}% · {lastRun.executedAt}</span>
                                <p className="exec-agent-task" style={{ width: "100%" }}>{lastRun.reply}</p>
                              </div>
                            )}
                          </>
                        )}
                      </>
                    );
                  })()}
                </div>
              {(selectedAgent.weeklyQuota || selectedAgent.activeTask || selectedAgent.telemetryMeta) && (
                <div className="exec-agent-telemetry" aria-label="Telemetria y cuota semanal">
                  {selectedAgent.weeklyQuota && (
                    <p className="exec-agent-quota">
                      Cuota semanal: {selectedAgent.weeklyQuota.usedTokens.toLocaleString()} / {selectedAgent.weeklyQuota.limitTokens.toLocaleString()} tok
                      {" ("}restante: {selectedAgent.weeklyQuota.remainingTokens.toLocaleString()} · {Math.round(selectedAgent.weeklyQuota.usageRatio * 100)}% · {selectedAgent.weeklyQuota.alertLevel}{")"}
                    </p>
                  )}
                  {selectedAgent.activeTask && (
                    <p className="exec-agent-task">
                      Tarea {selectedAgent.activeTask.channel}: {selectedAgent.activeTask.state} ({selectedAgent.activeTask.priority})
                      {selectedAgent.activeTask.externalRef ? ` · ${selectedAgent.activeTask.externalRef}` : ""}
                    </p>
                  )}
                  {selectedAgent.telemetryMeta && (
                    <p className="exec-agent-meta">
                      Telemetria: {selectedAgent.telemetryMeta.transport} · seq #{selectedAgent.telemetryMeta.sequence}
                      {(selectedAgent.telemetryMeta.isStale || isTelemetryStale(selectedAgent.telemetryMeta, 120_000)) ? " · desactualizada" : " · al dia"}
                    </p>
                  )}
                </div>
              )}

              <div className="row wrap-gap">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="secondary"
                    onClick={() => {
                      ask(q);
                      setQuestion("");
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="exec-chat-log">
                {messages.length === 0 && (
                  <p className="exec-chat-empty">
                    Elige una pregunta rápida o escribe abajo para consultar a este agente.
                  </p>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`exec-chat-msg ${m.role}`}>
                    <strong>{m.role === "user" ? "T\u00fa" : selectedAgent.name}:</strong> {m.text}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault();
                  ask(question);
                  setQuestion("");
                }}
              >
                <input
                  placeholder={"Preg\u00fantale qu\u00e9 est\u00e1 haciendo..."}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                />
                <button type="submit" className="primary"><Send size={14} /> Consultar</button>
              </form>
            </div>
          )}
        </div>
      )}
    </section>
  );
}



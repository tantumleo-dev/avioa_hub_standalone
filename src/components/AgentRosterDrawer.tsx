import { useEffect, useMemo, useRef, useState } from "react";
import type { DirectoryAgent, EnrichedAgentStep, TelemetrySummary } from "../telemetry/agentSimulation";
import { answerAgentQuestion, buildFiftyAgentDirectory } from "../telemetry/agentSimulation";
import { isTelemetryStale } from "../telemetry/quotaAndFreshness";
import { buildDispatchIdempotencyKey, createHubClient, HubApiError, type TaskDispatchChannel } from "../api/hubClient";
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
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);
  const activeDispatchKeyRef = useRef<{ signature: string; key: string } | null>(null);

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
      setDispatchNotice("Cliente HTTP no conectado.");
      return;
    }
    const ref = externalRef.trim();
    if (!ref) {
      setDispatchNotice("Ingresa una referencia externa (ej. ticket o chat ID).");
      return;
    }
    const key = getOrCreateDispatchKey("assign", `${dispatchChannel}:${ref}:${selectedId}`);
    setDispatchBusy(true);
    setDispatchNotice(null);
    try {
      const res = await hubClient.assignTask({
        channel: dispatchChannel,
        externalRef: ref,
        targetAgentId: selectedId,
        idempotencyKey: key,
      });
      setActiveTaskId(res.taskId);
      activeDispatchKeyRef.current = null;
      setDispatchNotice(res.duplicate ? `Tarea duplicada reutilizada: ${res.taskId}` : `Tarea asignada: ${res.taskId} (${res.status})`);
    } catch (err) {
      const msg = err instanceof HubApiError ? err.message : "Error al asignar tarea";
      setDispatchNotice(`${msg} (reintenta para reusar la misma clave)`);
    } finally {
      setDispatchBusy(false);
    }
  }

  async function handleReassignTask() {
    if (!hubClient) {
      setDispatchNotice("Cliente HTTP no conectado.");
      return;
    }
    const taskId = activeTaskId.trim();
    const toAgentId = reassignTargetId.trim();
    if (!taskId || !toAgentId) {
      setDispatchNotice("Indica el taskId activo y el agente destino.");
      return;
    }
    const key = getOrCreateDispatchKey("reassign", `${taskId}:${toAgentId}`);
    setDispatchBusy(true);
    setDispatchNotice(null);
    try {
      const res = await hubClient.reassignTask({
        taskId,
        fromAgentId: selectedId,
        toAgentId,
        idempotencyKey: key,
      });
      activeDispatchKeyRef.current = null;
      setDispatchNotice(res.duplicate ? `Reasignaci\u00f3n duplicada: ${res.taskId}` : `Reasignada a ${res.assignedAgentId ?? toAgentId}`);
    } catch (err) {
      const msg = err instanceof HubApiError ? err.message : "Error al reasignar tarea";
      setDispatchNotice(`${msg} (reintenta para reusar la misma clave)`);
    } finally {
      setDispatchBusy(false);
    }
  }

  async function handleCancelTask() {
    if (!hubClient) {
      setDispatchNotice("Cliente HTTP no conectado.");
      return;
    }
    const taskId = activeTaskId.trim();
    if (!taskId) {
      setDispatchNotice("Indica el taskId a cancelar.");
      return;
    }
    const key = getOrCreateDispatchKey("cancel", taskId);
    setDispatchBusy(true);
    setDispatchNotice(null);
    try {
      const res = await hubClient.cancelTask({ taskId, idempotencyKey: key });
      activeDispatchKeyRef.current = null;
      setDispatchNotice(res.duplicate ? `Cancelaci\u00f3n duplicada: ${res.taskId}` : `Tarea cancelada: ${res.taskId}`);
    } catch (err) {
      const msg = err instanceof HubApiError ? err.message : "Error al cancelar tarea";
      setDispatchNotice(`${msg} (reintenta para reusar la misma clave)`);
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
                <div className="exec-agent-dispatch" aria-label="Despacho de tareas idempotente">
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      value={dispatchChannel}
                      onChange={(e) => setDispatchChannel(e.target.value as TaskDispatchChannel)}
                      disabled={dispatchBusy}
                    >
                      <option value="bitrix">Bitrix</option>
                      <option value="telegram">Telegram</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Ref externa (ticket / chat)"
                      value={externalRef}
                      onChange={(e) => setExternalRef(e.target.value)}
                      disabled={dispatchBusy}
                    />
                    <button type="button" onClick={handleAssignTask} disabled={dispatchBusy || !hubClient}>
                      Asignar
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
                    <input
                      type="text"
                      placeholder="taskId activo"
                      value={activeTaskId}
                      onChange={(e) => setActiveTaskId(e.target.value)}
                      disabled={dispatchBusy}
                    />
                    <input
                      type="text"
                      placeholder="Agente destino"
                      value={reassignTargetId}
                      onChange={(e) => setReassignTargetId(e.target.value)}
                      disabled={dispatchBusy}
                    />
                    <button type="button" onClick={handleReassignTask} disabled={dispatchBusy || !hubClient}>
                      Reasignar
                    </button>
                    <button type="button" onClick={handleCancelTask} disabled={dispatchBusy || !hubClient}>
                      Cancelar
                    </button>
                  </div>
                  {dispatchNotice && <div className="exec-agent-meta" style={{ marginTop: 4 }}>{dispatchNotice}</div>}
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



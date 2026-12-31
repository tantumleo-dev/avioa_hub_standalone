import { useEffect, useMemo, useRef, useState } from "react";
import type { DirectoryAgent, EnrichedAgentStep, TelemetrySummary } from "../telemetry/agentSimulation";
import { answerAgentQuestion, buildFiftyAgentDirectory } from "../telemetry/agentSimulation";
import { isTelemetryStale } from "../telemetry/quotaAndFreshness";
import { buildDispatchIdempotencyKey, createHubClient, HubApiError, type TaskDispatchChannel } from "../api/hubClient";
import type { ExecEdge } from "./ExecutiveResultCard";
import { Activity, Bot, Check, ChevronDown, ChevronUp, Clock, Coins, Copy, Cpu, Search, Send, ShieldAlert, Sparkles } from "lucide-react";

const QUICK_QUESTIONS = [
  "\u00bfEn qu\u00e9 cotizaciones o viajes ayudaste?",
  "\u00bfPor qu\u00e9 se paus\u00f3 o revis\u00f3 un caso?",
  "\u00bfC\u00f3mo va tu cupo y ritmo de atenci\u00f3n?",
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
  const [question, setQuestion] = useState("");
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
  const [cloudPaused, setCloudPaused] = useState(false);
  const rosterListRef = useRef<HTMLDivElement | null>(null);
  const [liveTicksByAgent, setLiveTicksByAgent] = useState<Record<string, number>>({});
  const SHOW_DISPATCH_PANEL = false;
  const [dispatchStatus, setDispatchStatus] = useState<{ kind: "ok" | "dup" | "err"; label: string; detail?: string; keyHint?: string } | null>(null);
  const activeDispatchKeyRef = useRef<{ signature: string; key: string } | null>(null);
  const [lastRetryAction, setLastRetryAction] = useState<"assign" | "reassign" | "cancel" | null>(null);

  function formatKeyHint(key: string): string {
    if (key.length <= 14) return key;
    return `${key.slice(0, 8)}\u2026${key.slice(-5)}`;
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

  const compareAgentOrder = (a: { id?: string; name?: string }, b: { id?: string; name?: string }) => String(a.name ?? a.id ?? "").localeCompare(String(b.name ?? b.id ?? ""), "es", { numeric: true, sensitivity: "base" });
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

  const [liveHeaderDelta, setLiveHeaderDelta] = useState(0);
  useEffect(() => {
    if (cloudPaused || telemetry.source === "real") return;
    const id = window.setInterval(() => {
      setLiveHeaderDelta((prev) => (prev >= 4800 ? 1240 : prev + 18));
    }, 1200);
    return () => window.clearInterval(id);
  }, [cloudPaused, telemetry.source]);
  const displayTokens = telemetry.source === "real"
    ? telemetry.totalTokens
    : telemetry.totalTokens + liveHeaderDelta;
  const displayCostUsd = telemetry.source === "real"
    ? telemetry.estimatedCostUsd
    : telemetry.estimatedCostUsd + (liveHeaderDelta / 1000) * 0.002;
  const liveAgentsCount = useMemo(() => directory.filter((a) => a.isLiveStep).length, [directory]);
  const buildTravelAgentReply = (
    question: string,
    agent: { id?: string; name?: string; area?: string; status?: string },
    usedTokens: number,
    paused: boolean
  ) => {
    const q = question.toLowerCase();
    const area = agent.area ?? "Atención";
    const name = agent.name ?? "Agente";
    const quotaLeft = Math.max(0, 12000 - usedTokens);
    const stateLabel = paused
      ? "en pausa manual para revisar con un asesor"
      : agent.status === "activo"
        ? "atendiendo casos en curso"
        : "en guardia, listo para tomar consultas";

    if (q.includes("cotiz") || q.includes("tarifa") || q.includes("precio") || q.includes("corrida")) {
      return `${name} (${area}): estoy ${stateLabel}. En cotizaciones y viajes reviso disponibilidad, opciones de tarifa y condiciones antes de enviar la propuesta al cliente.`;
    }
    if (q.includes("pausa") || q.includes("respaldo") || q.includes("demora")) {
      return paused
        ? `${name} (${area}): pausé el avance automático para evitar enviar cambios sin confirmar con el equipo o con el pasajero.`
        : `${name} (${area}): no hay respaldo activo; si un proveedor responde lento o cambia una tarifa, escalo el caso a revisión humana.`;
    }
    if (q.includes("token") || q.includes("consum") || q.includes("cuota")) {
      return `${name} (${area}): llevo ${usedTokens.toLocaleString("es-CO")} tokens usados esta semana y me quedan ${quotaLeft.toLocaleString("es-CO")} disponibles para seguir respondiendo consultas.`;
    }
    return `${name} (${area}): estoy ${stateLabel}. Si necesitas apoyo con cotizaciones, cambios de itinerario o seguimiento a pasajeros, dime el caso y te resumo el siguiente paso.`;
  };
  // avioa-travel-qa-responses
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
    <section className={`card exec-telemetry-panel${cloudPaused ? " is-paused" : ""}`} aria-label="Telemetr\u00eda y directorio de agentes">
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
          <span className="exec-kpi"><Cpu size={13} /> Tokens: {displayTokens.toLocaleString()}</span>
          <span className="exec-kpi"><Coins size={13} /> Costo est.: ${telemetry.estimatedCostUsd.toFixed(4)}</span>
        <div className="token-budget-wrap" aria-label="Presupuesto estimado de tokens" title={`Consumo: ${displayTokens.toLocaleString()} / 12,000 tokens`}>
          <div className="token-budget-meta"><span>Presupuesto demo</span><span>{displayTokens.toLocaleString()} / 12,000</span></div>
          <div className="token-budget-track">
            <div className="token-budget-fill" style={{ width: `${Math.min(100, Math.round((displayTokens / 12000) * 100))}%` }} />
          </div>
        </div>
          <button type="button" className="secondary" onClick={() => setOpen((v) => !v)}>
            {open ? <><ChevronUp size={15} /> Ocultar roster (50)</> : <><Bot size={15} /> Ver 50 agentes <ChevronDown size={15} /></>}
          </button>
        </div>
      </div>

      {open && steps.length === 0 && (
        <div className="exec-empty-run-banner">
          Guardia activa · 50 agentes listos (cotizaciones, itinerarios y soporte). Selecciona un agente abajo o ejecuta un escenario para comparar corridas.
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

            <div ref={rosterListRef} className="exec-roster-items">
              {[...filtered].sort(compareAgentOrder).map((agent) => (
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
                {SHOW_DISPATCH_PANEL && (
<div className="exec-agent-dispatch" aria-label="Despacho de tareas idempotente">

                  <div className="exec-dispatch-head">

                    <span className="exec-dispatch-title">Despacho · {selectedAgent.name}</span>

                    <div className="exec-dispatch-tabs" role="tablist" aria-label="Modo de despacho">

                      <button type="button" role="tab" aria-selected={dispatchTab === "assign"} className={dispatchTab === "assign" ? "is-active" : ""} onClick={() => { setDispatchTab("assign"); setConfirmCancel(false); }} disabled={dispatchBusy}>Asignar</button>

                      <button type="button" role="tab" aria-selected={dispatchTab === "manage"} className={dispatchTab === "manage" ? "is-active" : ""} onClick={() => { setDispatchTab("manage"); setConfirmCancel(false); }} disabled={dispatchBusy}>Gestionar{activeTaskId ? " •" : ""}</button>

                    </div>

                  </div>

                  {dispatchTab === "assign" ? (

                    <div className="exec-dispatch-grid">

                      <label className="exec-dispatch-field"><span>Canal</span><select value={dispatchChannel} onChange={(e) => setDispatchChannel(e.target.value as TaskDispatchChannel)} disabled={dispatchBusy}><option value="bitrix">Bitrix</option><option value="telegram">Telegram</option></select></label>

                      <label className="exec-dispatch-field exec-dispatch-grow"><span>Referencia externa</span><input type="text" placeholder="Ticket, deal o chat ID" value={externalRef} onChange={(e) => setExternalRef(e.target.value)} disabled={dispatchBusy} /></label>

                      <button type="button" className="exec-dispatch-primary" onClick={handleAssignTask} disabled={dispatchBusy || !hubClient}>{dispatchBusy ? "Enviando..." : "Asignar"}</button>

                    </div>

                  ) : (

                    <div className="exec-dispatch-grid">

                      <label className="exec-dispatch-field exec-dispatch-grow"><span>taskId activo</span><div className="exec-dispatch-inline"><input type="text" placeholder="Se autocompleta al asignar" value={activeTaskId} onChange={(e) => { setActiveTaskId(e.target.value); setConfirmCancel(false); }} disabled={dispatchBusy} />{activeTaskId && (<button type="button" className="exec-dispatch-ghost" title="Limpiar taskId" onClick={() => { setActiveTaskId(""); setConfirmCancel(false); }} disabled={dispatchBusy}>x</button>)}</div></label>

                      <label className="exec-dispatch-field exec-dispatch-grow"><span>Agente destino</span><input type="text" placeholder="Ej. agente-04" value={reassignTargetId} onChange={(e) => setReassignTargetId(e.target.value)} disabled={dispatchBusy} /></label>

                      <div className="exec-dispatch-actions"><button type="button" onClick={handleReassignTask} disabled={dispatchBusy || !hubClient}>Reasignar</button><button type="button" className={confirmCancel ? "exec-dispatch-danger" : ""} onClick={handleCancelTask} disabled={dispatchBusy || !hubClient}>{confirmCancel ? "Confirmar?" : "Cancelar"}</button></div>

                    </div>

                  )}

                  {dispatchStatus && (
  <div className="exec-dispatch-status">
    <span className={`exec-agent-badge is-${dispatchStatus.kind}`}>{dispatchStatus.label}</span>
    {dispatchStatus.keyHint && <span className="exec-agent-meta">idemp: {dispatchStatus.keyHint}</span>}
    {dispatchStatus.detail && <span className="exec-agent-meta" title={dispatchStatus.detail}>{dispatchStatus.detail}</span>}
    {dispatchStatus.kind === "err" && lastRetryAction && (
      <button
        type="button"
        className="exec-dispatch-retry"
        disabled={dispatchBusy || !hubClient}
        onClick={() => {
          if (lastRetryAction === "assign") void handleAssignTask();
          else if (lastRetryAction === "reassign") void handleReassignTask();
          else void handleCancelTask();
        }}
      >
        Reintentar
      </button>
    )}
  </div>
)}

                </div>                            )}
              {/* avioa-cloud-live-card */}
              {(() => {
                const seed = Array.from(String(selectedAgent.id ?? selectedAgent.name ?? "")).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
                const fallbackBase = selectedAgent.weeklyQuota?.usedTokens ?? selectedAgent.tokensUsed ?? 0;
                const simBase = fallbackBase > 0 ? fallbackBase : (240 + ((seed * 137) % 4800));
                const agentTicks = liveTicksByAgent[selectedAgent.id] ?? 0;
                const stepTokens = 9 + (seed % 19);
                const used = simBase + agentTicks * stepTokens;
                const limit = selectedAgent.weeklyQuota?.limitTokens ?? 12000;
                const remaining = selectedAgent.weeklyQuota?.remainingTokens ?? Math.max(0, limit - used);
                const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
                const isActive = !cloudPaused && (agentTicks > 0 || selectedAgent.status === "activo" || Boolean(selectedAgent.activeTask));
                const portalLabel = dispatchChannel === "whatsapp" ? "WhatsApp Cloud" : "Bitrix24";
                return (
                  <>
                    <div className="exec-group-live-strip" aria-label="Consumo grupal en tiempo real">
                      <div className="exec-group-live-meta">
                        <strong>Equipo de viajes en vivo</strong>
                        <span>Estado: {isActive ? "Activo" : "Guardia"}</span>
                        <span>Tokens: {used.toLocaleString()}</span>
                        <span>Cuota: {pct}%</span>
                      </div>
                      <div className="exec-group-live-bar" aria-hidden="true">
                        <div className="exec-group-live-fill" style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                    <div className={`exec-live-card ${cloudPaused ? "is-paused" : ""}`}>
                      <div className={`exec-cloud-badge ${isActive ? "" : "is-idle"}`} aria-hidden="true">
                        <svg viewBox="0 0 68 48" className="exec-cloud-svg" fill="none">
                          <path className="exec-cloud-spark" d="M56 10l1.3 3.2L60.5 14.5l-3.2 1.3L56 19l-1.3-3.2-3.2-1.3 3.2-1.3L56 10Z" fill="#fde68a" />
                          <path d="M16 38h33a11.5 11.5 0 0 0 1.2-22.9A15.5 15.5 0 0 0 20.2 13.5 10.5 10.5 0 0 0 16 38Z" fill="url(#avioaCloudRich)" stroke="rgba(224,242,254,0.92)" strokeWidth="1.8" strokeLinejoin="round" />
                          <circle cx="26.5" cy="27.2" r="2.7" fill="#0f172a" />
                          <circle cx="39.5" cy="27.2" r="2.7" fill="#0f172a" />
                          <path d="M30.2 32.2c1.8 1.7 3.8 1.7 5.6 0" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" />
                          <defs>
                            <linearGradient id="avioaCloudRich" x1="12" y1="9" x2="54" y2="40" gradientUnits="userSpaceOnUse">
                              <stop offset="0%" stopColor="#ffffff" />
                              <stop offset="55%" stopColor="#e0f2fe" />
                              <stop offset="100%" stopColor="#7dd3fc" />
                            </linearGradient>
                          </defs>
                        </svg>
                      </div>
                      <div className="exec-live-body">
                        <div className="exec-live-top">
                          <strong>{selectedAgent.name}</strong>
                          <span className="exec-agent-meta">{selectedAgent.area}</span>
                          <span className="exec-portal-pill"><span className="exec-portal-dot" aria-hidden="true" />{portalLabel}</span>
                        </div>
                        <div className="exec-live-action">{selectedAgent.lastActivity}</div>
                        <div className="exec-live-metrics">
                          <span>Consumido: {used.toLocaleString()} tok</span>
                          <span>Restante semanal: {remaining.toLocaleString()} tok</span>
                          <span>{isActive ? "Trabajando ahora" : "En espera"}</span>
                        </div>
                        <div className="exec-quota-inline">
                          <div className="exec-quota-inline-head">
                            <span>Cuota semanal ({pct}%)</span>
                            <span>{used.toLocaleString()} / {limit.toLocaleString()}</span>
                          </div>
                          <div className="exec-quota-track" aria-hidden="true">
                            <div className={`exec-quota-fill ${pct >= 85 ? "is-warn" : ""}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      </div>
                      <button type="button" className="exec-dispatch-ghost exec-live-toggle" onClick={() => setCloudPaused((v) => !v)}>{cloudPaused ? "Reanudar" : "Pausar"}</button>
                    </div>
                  </>
                );
              })()}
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

  useEffect(() => {
    if (rosterListRef.current) {
      rosterListRef.current.scrollTop = 0;
    }
  }, [selectedAgent?.id]);

  useEffect(() => {
    if (cloudPaused || !selectedAgent?.id) return;
    const agentId = selectedAgent.id;
    const timer = window.setInterval(() => {
      setLiveTicksByAgent((prev) => ({
        ...prev,
        [agentId]: (prev[agentId] ?? 0) + 1,
      }));
    }, 1200);
    return () => window.clearInterval(timer);
  }, [cloudPaused, selectedAgent?.id]);
}



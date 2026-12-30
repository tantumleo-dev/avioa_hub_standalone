import { useEffect, useMemo, useState } from 'react';
import { createHubClient, HubApiError } from './api/hubClient';
import { GraphView } from './components/GraphView';
import { IsoSpacesView } from './isometric/IsoSpacesView';
import type { PreviewResponse, RunResponse } from './types/orchestration';
import { ExecutiveResultCard, type ExecRunResult } from "./components/ExecutiveResultCard";
import { AgentRosterDrawer } from "./components/AgentRosterDrawer";
import { enrichRunSteps } from "./telemetry/agentSimulation";
import { ThemeToggle } from "./components/ThemeToggle";

const PRESETS = [
  {
    label: 'Resumen sano',
    hint: 'Flujo normal sin bloqueos',
    input: 'Resume el estado del portal',
    confirmHighRisk: true,
  },
  {
    label: 'Bloqueo alto riesgo',
    hint: 'Valida la barrera de seguridad',
    input: 'Ejecuta cambio crítico en producción',
    confirmHighRisk: false,
  },
  {
    label: 'Respaldo / pausa',
    hint: 'Prueba contingencia y espera',
    input: 'Analiza latencia y proveedores',
    confirmHighRisk: true,
  },
];

function summarizeRunStatus(status?: string): { label: string; detail: string } {
  switch (status) {
    case 'completed':
      return {
        label: 'Completado',
        detail: 'La solicitud recorri los agentes esperados sin interrupciones.',
      };
    case 'partial':
      return {
        label: 'Completado con respaldo o pausa',
        detail: 'Hubo contingencia, límite temporal o algún paso pendiente de revisión.',
      };
    case 'blocked':
      return {
        label: 'Detenido por seguridad',
        detail: 'Un paso sensible se bloque hasta autorizar acciones de alto riesgo.',
      };
    default:
      return {
        label: status ?? 'Sin ejecutar',
        detail: 'Revisa el detalle del mapa o despliega las trazas tcnicas.',
      };
  }
}

export default function App() {
  const [baseUrl, setBaseUrl] = useState('');
  const client = useMemo(() => createHubClient(baseUrl), [baseUrl]);

  const [viewMode, setViewMode] = useState<'iso' | 'console'>('iso');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('avioa-theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [showTechHeader, setShowTechHeader] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [runResult, setRunResult] = useState<RunResponse | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [entryPromptId, setEntryPromptId] = useState('router');
  const [conversationId, setConversationId] = useState(() => `demo-${Date.now()}`);
  const [input, setInput] = useState(PRESETS[0].input);
  const [confirmHighRisk, setConfirmHighRisk] = useState(true);
  const [maxSteps, setMaxSteps] = useState(6);

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [running, setRunning] = useState(false);
  const [selectedPresetLabel, setSelectedPresetLabel] = useState<string | null>(PRESETS[0]?.label ?? null);
  const [lastRunAt, setLastRunAt] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  function applyRateLimitCooldown(err: unknown) {
    if (err instanceof HubApiError && err.statusCode === 429) {
      const extErr = err as HubApiError & { retryAfterSec?: number; retryAfterMs?: number };
      const waitSec = extErr.retryAfterSec ?? (typeof extErr.retryAfterMs === "number" ? Math.ceil(extErr.retryAfterMs / 1000) : 15);
      setCooldownUntil(Date.now() + waitSec * 1000);
    }
  }

  async function loadPreview() {
    setLoadingPreview(true);
    setErrorBanner(null);
    try {
      const data = await client.getPreview(entryPromptId, maxSteps);
      setPreview(data);
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setLoadingPreview(false);
    }
  }

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem('avioa-theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    void loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runScenario(nextInput: string, nextConfirm: boolean) {
    setRunning(true);
    setErrorBanner(null);
    try {
      const res = await client.run({
        entryPromptId,
        conversationId,
        input: nextInput,
        confirmHighRisk: nextConfirm,
        budget: { maxSteps },
      });
      setRunResult(res);
            setLastRunAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      await loadPreview();
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setRunning(false);
    }
  }

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    await runScenario(input, confirmHighRisk);
  }

  const activeNodes = preview?.nodes ?? [];
  const activeEdges = runResult?.edges ?? preview?.edges ?? [];
  const activeSteps = runResult?.steps ?? [];
  const statusSummary = summarizeRunStatus(runResult?.status);
  const telemetry = useMemo(
    () => enrichRunSteps(runResult as ExecRunResult | null),
    [runResult],
  );
  const [replayCount, setReplayCount] = useState(0);
  const isReplaying = telemetry.steps.length > 0 && replayCount < telemetry.steps.length;

  useEffect(() => {
    const total = telemetry.steps.length;
    if (total === 0) {
      setReplayCount(0);
      return;
    }
    setReplayCount(1);
    const id = window.setInterval(() => {
      setReplayCount((prev) => {
        if (prev >= total) {
          window.clearInterval(id);
          return total;
        }
        return prev + 1;
      });
    }, 650);
    return () => window.clearInterval(id);
  }, [runResult?.runId, telemetry.steps.length]);

  function buildRunSummary(): string {
    const lines = [
      `Estado: ${statusSummary.label} (${runResult?.status ?? 'sin estado'})`,
      lastRunAt ? `Hora: ${lastRunAt}` : null,
      selectedPresetLabel ? `Escenario: ${selectedPresetLabel}` : null,
      `Pasos activos: ${activeSteps.length} | Rutas: ${activeEdges.length}`,
      errorBanner ? `Error: ${errorBanner}` : null,
    ].filter(Boolean);
    return lines.join('\n');
  }

  async function handleCopySummary() {
    const text = buildRunSummary();
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      setErrorBanner('No se pudo copiar el resumen al portapapeles.');
    }
  }

  return (
    <main className="layout">
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-logo-wrap">
            <img
              src="/logo-avioa.png"
              alt="aVioa Agencia de Viajes"
              className="brand-logo"
              onError={(e) => {
                const img = e.currentTarget;
                img.style.display = 'none';
                if (!img.parentElement?.querySelector('.brand-fallback')) {
                  const span = document.createElement('span');
                  span.className = 'brand-fallback';
                  span.textContent = 'aVioa';
                  img.parentElement?.appendChild(span);
                }
              }}
            />
          </div>
          <div>
            <h1>Centro de Operación aVioa</h1>
            <p className="muted">Coordinación de equipos y agentes en tiempo real</p>
          </div>
        </div>
        <div className="row">
          <ThemeToggle theme={theme} onToggle={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))} />
          <div className="view-toggle" role="group" aria-label="Modo de vista">
            <button
              type="button"
              className={viewMode === 'iso' ? 'active' : ''}
              onClick={() => setViewMode('iso')}
            >
              Espacios 2D
            </button>
            <button
              type="button"
              className={viewMode === 'console' ? 'active' : ''}
              onClick={() => setViewMode('console')}
            >
              Consola
            </button>
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => setShowTechHeader((prev) => !prev)}
          >
            {showTechHeader ? 'Ocultar conexión' : 'Conexión'}
          </button>
          <button type="button" onClick={() => void loadPreview()} disabled={loadingPreview || cooldownSec > 0}>
            {loadingPreview ? 'Cargando...' : 'Actualizar mapa'}
          </button>
        </div>
      </header>

      {showTechHeader && (
        <div className="card tech-strip">
          <label className="field flex-1">
            <span>Servidor destino (vacío = proxy local :3000)</span>
            <input
              placeholder="http://localhost:3000"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </label>
        </div>
      )}

      {(running || loadingPreview) && (
        <div className="avioa-run-bar" role="progressbar" aria-label="Ejecutando orquestación" />
      )}

      {errorBanner && <div className="alert">{errorBanner}</div>}
            {cooldownSec > 0 && (
              <div className="alert muted">
                Espera {cooldownSec}s antes de volver a consultar para evitar saturar el servidor.
              </div>
            )}

      <div key={viewMode} className="avioa-view-enter">
        {viewMode === 'iso' ? (
          <IsoSpacesView
            nodes={activeNodes}
            edges={activeEdges}
            steps={activeSteps}
            runStatus={runResult?.status}
          />
        ) : (
          <GraphView
            nodes={activeNodes}
            edges={activeEdges}
            steps={activeSteps}
          />
        )}
      </div>

      <section className="grid-2 exec-grid">
        <form className="card exec-form" onSubmit={(e) => void handleRun(e)}>
          <div className="card-header">
            <div>
              <h2>Probar escenario</h2>
              <p className="muted">Coordinación de equipos y agentes en tiempo real</p>
            </div>
          </div>

          <div className="presets-grid">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`preset-card ${selectedPresetLabel === p.label ? 'active' : ''}`}
                disabled={running}
                onClick={() => {
                  setSelectedPresetLabel(p.label);
                  setInput(p.input);
                  setConfirmHighRisk(p.confirmHighRisk);
                }}
              >
                <strong>{p.label}</strong>
                <span>{p.hint}</span>
              </button>
            ))}
          </div>

          <label className="field">
            <span>Instrucción para el equipo</span>
            <textarea rows={3} value={input} onChange={(e) => setInput(e.target.value)} />
          </label>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={confirmHighRisk}
              onChange={(e) => setConfirmHighRisk(e.target.checked)}
            />
            <span>Autorizar acciones sensibles (permite pasos críticos como ejecución/escritura)</span>
          </label>

          <button type="submit" className="primary" disabled={running}>
            {running ? 'Probando escenario...' : 'Probar escenario'}
          </button>

          <details className="exec-tech-drawer">
            <summary>Opciones avanzadas de prueba</summary>
            <div className="drawer-body">
              <label className="field">
                <span>Agente inicial (Entry Prompt ID)</span>
                <input value={entryPromptId} onChange={(e) => setEntryPromptId(e.target.value)} />
              </label>

              <div className="row">
                <label className="field flex-1">
                  <span>ID de conversacin</span>
                  <input value={conversationId} onChange={(e) => setConversationId(e.target.value)} />
                </label>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setConversationId(`demo-${Date.now()}`)}
                >
                  Nuevo ID
                </button>
              </div>

              <label className="field">
                <span>Mximo de pasos</span>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={maxSteps}
                  onChange={(e) => setMaxSteps(Number(e.target.value) || 6)}
                />
              </label>
            </div>
          </details>
        </form>

        <section className="card">
          <div className="card-header">
            <div>
              <h2>Resultado ejecutivo</h2>
              <p className="muted">Coordinación de equipos y agentes en tiempo real</p>
            </div>
            {runResult && (
              <span className={`pill status-${runResult.status}`}>{statusSummary.label}</span>
            )}
          </div>

          {!runResult ? (
            <div className="empty-state">
              <p className="muted">
                Aún no hay una corrida reciente. Elige un escenario a la izquierda o lanza una prueba
                directa para ver cómo responde el mapa.
              </p>
              <div className="row wrap-gap">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="secondary"
                    disabled={running}
                    onClick={() => {
                      setInput(p.input);
                      setConfirmHighRisk(p.confirmHighRisk);
                      void runScenario(p.input, p.confirmHighRisk);
                    }}
                  >
                    Probar: {p.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {runResult.finalOutput && (() => {
                const formatted = formatExecutiveOutput(runResult.finalOutput);
                return (
                  <ExecutiveResultCard
                    result={runResult as ExecRunResult | null}
                    isRunning={running}
                    onAuthorizeAndRetry={() => {
                      setConfirmHighRisk(true);
                      void runScenario(input, true);
                    }}
                    technicalSlot={
                      <>
                        {formatted.text && (
                          <div className="output-box">{formatted.text}</div>
                        )}
                        {formatted.rawJson && (
                          <details className="exec-tech-drawer">
                            <summary>Ver respuesta estructurada (JSON)</summary>
                            <pre className="output-box">{formatted.rawJson}</pre>
                          </details>
                        )}
                        <details className="exec-tech-drawer">
                          <summary>Ver registro de pasos ({runResult.steps.length})</summary>
                          <div className="meta-line">
                            <span>runId: <code>{runResult.runId}</code></span>
                            <span>conv: <code>{runResult.conversationId}</code></span>
                          </div>
                          <ul className="steps-list">
                            {runResult.steps.map((step) => (
                              <li key={step.stepId} className={`step-item status-${step.status}`}>
                                <div className="step-head">
                                  <strong>{step.agentId}</strong>
                                  <span>{step.provider}{step.model ? ` · ${step.model}` : ''}</span>
                                  <span className="pill">{step.status}</span>
                                </div>
                                <div className="step-sub">
                                  <span>{step.latencyMs} ms</span>
                                  {step.reason && <span>motivo: {step.reason}</span>}
                                  {typeof step.retryAfterSeconds === 'number' && (
                                    <span>reintentar en {step.retryAfterSeconds}s</span>
                                  )}
                                </div>
                                {step.outputPreview && <p className="step-preview">{step.outputPreview}</p>}
                              </li>
                            ))}
                          </ul>
                        </details>
                      </>
                    }
                  />
                );
              })()}
            </>
          )}
        </section>
      </section>
      <AgentRosterDrawer
        hubClient={client}
        steps={telemetry.steps}
        edges={(runResult?.edges ?? []) as any}
        telemetry={telemetry.summary}
        isReplaying={isReplaying}
        replayCount={replayCount}
      />

    </main>
  );
}

function formatExecutiveOutput(raw?: string): { text: string; rawJson?: string } {
  if (!raw) return { text: '' };
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return { text: raw };
  try {
    const parsed = JSON.parse(trimmed) as { summary?: unknown };
    if (typeof parsed.summary === 'string' && parsed.summary.trim().length > 0) {
      return {
        text: parsed.summary.trim(),
        rawJson: JSON.stringify(parsed, null, 2),
      };
    }
  } catch {
    // Si no es JSON vlido, se muestra el texto original.
  }
  return { text: raw };
}

function formatError(err: unknown): string {
  if (err instanceof HubApiError) {
    if (err.statusCode === 429) {
      return 'El sistema está en pausa temporal por exceso de consultas. Espera unos segundos y vuelve a intentar.';
    }
    return 'No se pudo completar la consulta en este momento. Revisa la conexión e inténtalo de nuevo.';
  }
  return err instanceof Error ? err.message : 'Error inesperado';
}

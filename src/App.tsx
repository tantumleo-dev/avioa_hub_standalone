import { useEffect, useMemo, useState } from 'react';
import { createHubClient, HubApiError } from './api/hubClient';
import { GraphView } from './components/GraphView';
import { IsoSpacesView } from './isometric/IsoSpacesView';
import type { PreviewResponse, RunResponse } from './types/orchestration';

const PRESETS = [
  { label: 'Resumen sano', input: 'Resume el estado del portal', confirmHighRisk: true },
  { label: 'Bloqueo alto riesgo', input: 'Ejecuta cambio crítico en producción', confirmHighRisk: false },
  { label: 'Failover / cooldown', input: 'Analiza latencia y proveedores', confirmHighRisk: true },
];

export default function App() {
  const [baseUrl, setBaseUrl] = useState('');
  const client = useMemo(() => createHubClient(baseUrl), [baseUrl]);

  const [viewMode, setViewMode] = useState<'iso' | 'console'>('iso');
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
    void loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setErrorBanner(null);
    try {
      const res = await client.run({
        entryPromptId,
        conversationId,
        input,
        confirmHighRisk,
        budget: { maxSteps },
      });
      setRunResult(res);
      await loadPreview();
    } catch (err) {
      setErrorBanner(formatError(err));
    } finally {
      setRunning(false);
    }
  }

  const activeNodes = preview?.nodes ?? [];
  const activeEdges = runResult?.edges ?? preview?.edges ?? [];
  const activeSteps = runResult?.steps ?? [];

  return (
    <main className="layout">
      <header className="topbar">
        <div>
          <h1>aVioa Multi-Agent Hub</h1>
          <p className="muted">Showcase independiente · preview, failover, cooldown y trazas</p>
        </div>
        <div className="row">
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
          <input
            className="input-sm"
            placeholder="Base URL (vacío = proxy :3000)"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <button type="button" onClick={() => void loadPreview()} disabled={loadingPreview}>
            {loadingPreview ? 'Cargando...' : 'Refrescar grafo'}
          </button>
        </div>
      </header>

      {errorBanner && <div className="alert">{errorBanner}</div>}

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

      <section className="grid-2">
        <form className="card" onSubmit={(e) => void handleRun(e)}>
          <div className="card-header">
            <h2>Panel de ejecución</h2>
            <div className="presets">
              {PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    setInput(p.input);
                    setConfirmHighRisk(p.confirmHighRisk);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <label className="field">
            <span>Entry Prompt / Agent ID</span>
            <input value={entryPromptId} onChange={(e) => setEntryPromptId(e.target.value)} />
          </label>

          <div className="row">
            <label className="field flex-1">
              <span>Conversation ID</span>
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
            <span>Max steps</span>
            <input
              type="number"
              min={1}
              max={12}
              value={maxSteps}
              onChange={(e) => setMaxSteps(Number(e.target.value) || 6)}
            />
          </label>

          <label className="field">
            <span>Input</span>
            <textarea rows={3} value={input} onChange={(e) => setInput(e.target.value)} />
          </label>

          <label className="checkbox">
            <input
              type="checkbox"
              checked={confirmHighRisk}
              onChange={(e) => setConfirmHighRisk(e.target.checked)}
            />
            <span>confirmHighRisk (autorizar pasos sensibles como writer)</span>
          </label>

          <button type="submit" className="primary" disabled={running}>
            {running ? 'Ejecutando...' : 'Ejecutar orquestación'}
          </button>
        </form>

        <section className="card">
          <div className="card-header">
            <h2>Resultado y trazas</h2>
            {runResult && <span className={`pill status-${runResult.status}`}>{runResult.status}</span>}
          </div>

          {!runResult ? (
            <p className="muted">Ejecuta un escenario para inspeccionar pasos, proveedor y latencia.</p>
          ) : (
            <>
              <div className="meta-line">
                <span>runId: <code>{runResult.runId}</code></span>
                <span>conv: <code>{runResult.conversationId}</code></span>
              </div>
              {runResult.finalOutput && (
                <div className="output-box">{runResult.finalOutput}</div>
              )}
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
            </>
          )}
        </section>
      </section>
    </main>
  );
}

function formatError(err: unknown): string {
  if (err instanceof HubApiError) {
    if (err.statusCode === 429) {
      return `HTTP 429 (rate limit / cooldown activado): ${err.message}. Reintenta tras la ventana para ver simulated_circuit_open / partial.`;
    }
    return `HTTP ${err.statusCode}: ${err.message}`;
  }
  return err instanceof Error ? err.message : 'Error inesperado';
}
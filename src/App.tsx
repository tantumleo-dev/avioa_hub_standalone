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
  const [baseUrl, setBaseUrl] = useState<string>(() => {
    const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL?.trim();
    return envUrl ?? '';
  });
  const client = useMemo(() => createHubClient(baseUrl), [baseUrl]);
  const [hubHealth, setHubHealth] = useState<'checking' | 'connected' | 'degraded'>('checking');
  const [hubLatencyMs, setHubLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHubHealth('checking');

    client
      .health()
      .then((res) => {
        if (cancelled) return;
        setHubHealth(res.ok ? 'connected' : 'degraded');
        setHubLatencyMs(res.latencyMs);
      })
      .catch(() => {
        if (cancelled) return;
        setHubHealth('degraded');
        setHubLatencyMs(null);
      });

    return () => {
      cancelled = true;
    };
  }, [client]);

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
      setPreview((prev) => prev);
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
      setPreview((prev) => prev);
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
                  <span className="badge" data-status={hubHealth} translate="no">
            {hubHealth === 'connected'
              ? `Hub OK${hubLatencyMs !== null ? ` · ${hubLatencyMs}ms` : ''}`
              : hubHealth === 'checking'
                ? 'Verificando hub...'
                : 'Hub en contingencia'}
          </span>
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

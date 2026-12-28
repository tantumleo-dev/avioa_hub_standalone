import { Check, Copy } from "lucide-react";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";

export interface ExecStep {
  stepId: string;
  agentId: string;
  role: string;
  provider: string;
  status: string;
  reason?: string;
  latencyMs?: number;
  retryAfterSeconds?: number;
  outputPreview?: string;
}

export interface ExecEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  kind: string;
  status: string;
}

export interface ExecRunResult {
  runId?: string;
  status: string;
  finalOutput?: string;
  steps?: ExecStep[];
  edges?: ExecEdge[];
}

const ROLE_LABELS: Record<string, string> = {
  router: "Coordinaci\u00f3n",
  analyst: "An\u00e1lisis",
  writer: "Redacci\u00f3n",
};

const STEP_STATUS_LABELS: Record<string, string> = {
  completed: "Listo",
  fallback: "Respaldo activo",
  simulated_blocked: "Requiere aprobaci\u00f3n",
  simulated_circuit_open: "En pausa preventiva",
  error: "Con incidencia",
};

const REASON_LABELS: Record<string, string> = {
  kill_switch_env: "Respaldo autom\u00e1tico activado",
  risk_confirmation_required: "Pendiente de autorizaci\u00f3n",
  rate_limit_cooldown: "Pausa temporal por volumen",
  provider_error: "Cambio de ruta por contingencia",
};

function statusHeadline(status: string, isRunning: boolean): { title: string; subtitle: string; tone: string } {
  if (isRunning) {
    return {
      title: "Coordinando equipo\u2026",
      subtitle: "Validando rutas, seguridad y respaldo en tiempo real.",
      tone: "running",
    };
  }
  if (status === "completed") {
    return {
      title: "Listo sin contratiempos",
      subtitle: "El equipo complet\u00f3 la tarea en la ruta principal.",
      tone: "ok",
    };
  }
  if (status === "partial") {
    return {
      title: "Resuelto con respaldo",
      subtitle: "Se mantuvo la continuidad usando contingencia o revisi\u00f3n pendiente.",
      tone: "warn",
    };
  }
  return {
    title: "Detenido por seguridad",
    subtitle: "Se requiere confirmaci\u00f3n antes de continuar.",
    tone: "err",
  };
}

export function ExecutiveResultCard({
  result,
  isRunning,
  onAuthorizeAndRetry,
  technicalSlot,
}: {
  result: ExecRunResult | null;
  isRunning: boolean;
  onAuthorizeAndRetry?: () => void;
  technicalSlot?: ReactNode;
}) {
  const [techMode, setTechMode] = useState(false);
  const [copied, setCopied] = useState(false);

  const steps = result?.steps ?? [];
  const edges = result?.edges ?? [];
  const headline = statusHeadline(result?.status ?? "partial", isRunning);

  const needsAuth = useMemo(
    () => steps.some((s) => s.reason === "risk_confirmation_required"),
    [steps],
  );

  const totalSeconds = useMemo(() => {
    const ms = steps.reduce((acc, s) => acc + (s.latencyMs ?? 0), 0);
    return ms > 0 ? `${(ms / 1000).toFixed(2)} s` : "Instant\u00e1neo";
  }, [steps]);

  const summaryText = useMemo(() => {
    if (!result) return "";
    const lines = steps.map((s) => {
      const area = ROLE_LABELS[s.agentId] ?? s.role ?? s.agentId;
      const estado = STEP_STATUS_LABELS[s.status] ?? s.status;
      const nota = s.reason ? ` (${REASON_LABELS[s.reason] ?? s.reason})` : "";
      return `- ${area}: ${estado}${nota}`;
    });
    return [
      `Dictamen: ${headline.title}`,
      headline.subtitle,
      `Tiempo total: ${totalSeconds}`,
      result.finalOutput ? `Conclusi\u00f3n: ${result.finalOutput}` : "",
      ...lines,
    ]
      .filter(Boolean)
      .join("\n");
  }, [result, steps, headline.title, headline.subtitle, totalSeconds]);

  async function handleCopy() {
    if (!summaryText) return;
    await navigator.clipboard.writeText(summaryText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <section className="exec-reveal exec-card-shell" aria-live="polite">
      <div className="exec-top-bar">
        <div>
          <div className={isRunning ? "exec-pulse exec-headline" : "exec-headline"} data-tone={headline.tone}>
            {headline.title}
          </div>
          <p className="exec-subtitle">{headline.subtitle}</p>
        </div>

        <div className="exec-actions">
          <span className="exec-kpi">Tiempo: {totalSeconds}</span>
          {result && (
            <button type="button" className={copied ? "secondary exec-copy-btn is-copied" : "secondary exec-copy-btn"} onClick={handleCopy}>
      {copied ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar dictamen</>}
    </button>
          )}
          <button type="button" className="secondary" onClick={() => setTechMode((v) => !v)}>
            {techMode ? "Vista gerencial" : "Detalle t\u00e9cnico"}
          </button>
        </div>
      </div>

      {steps.length > 0 && (
        <div className="exec-stepper" key={result?.runId ?? "run"}>
          {steps.map((step, idx) => {
            const area = ROLE_LABELS[step.agentId] ?? step.role ?? step.agentId;
            const estado = STEP_STATUS_LABELS[step.status] ?? step.status;
            return (
              <div
                key={step.stepId}
                className="exec-step-card exec-reveal"
                data-status={step.status}
                style={{ '--step-index': idx } as React.CSSProperties}
              >
                <div className="exec-step-title">{area}</div>
                <div className="exec-step-state">{estado}</div>
                {step.reason && (
                  <div className="exec-step-note">
                    {REASON_LABELS[step.reason] ?? step.reason}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {edges.length > 0 && (
        <div className="exec-flow-wrap" aria-hidden="true">
          <svg width="100%" height="14" viewBox="0 0 300 14">
            <line
              x1="4"
              y1="7"
              x2="296"
              y2="7"
              stroke="currentColor"
              strokeWidth="2.5"
              className="exec-flow-line"
              opacity="0.65"
            />
          </svg>
        </div>
      )}

      {needsAuth && onAuthorizeAndRetry && (
        <div className="exec-cta-row exec-reveal">
          <button type="button" className="primary" onClick={onAuthorizeAndRetry}>
            Autorizar y reintentar
          </button>
        </div>
      )}

      {techMode && <div className="exec-tech-wrap">{technicalSlot}</div>}
    </section>
  );
}


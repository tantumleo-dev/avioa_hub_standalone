import type { ExecEdge, ExecRunResult, ExecStep } from "../components/ExecutiveResultCard";
import type {
  AgentActiveTask,
  AgentWeeklyQuota,
  TelemetryMeta,
} from "../types/orchestration";

export type TelemetrySource = "real" | "estimated";

export interface EnrichedAgentStep extends ExecStep {
  area: string;
  currentActivity: string;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd: number;
  telemetrySource: TelemetrySource;
  updatedAt: string;
}

export interface TelemetrySummary {
  tokensIn: number;
  tokensOut: number;
  totalTokens: number;
  estimatedCostUsd: number;
  source: TelemetrySource;
}

const AREA_BY_AGENT: Record<string, string> = {
  router: "Coordinaci\u00f3n y ruteo",
  analyst: "An\u00e1lisis y datos",
  writer: "Redacci\u00f3n ejecutiva",
};

const STATUS_ACTIVITY: Record<string, string> = {
  completed: "Entreg\u00f3 su dictamen sin novedades.",
  fallback: "Operando en ruta de respaldo por contingencia.",
  simulated_blocked: "Detenido a la espera de autorizaci\u00f3n sensible.",
  simulated_circuit_open: "En pausa preventiva para proteger la cuota.",
  error: "Report\u00f3 una incidencia; requiere revisi\u00f3n.",
};

const REASON_LABELS: Record<string, string> = {
  kill_switch_env: "respaldo autom\u00e1tico activado",
  risk_confirmation_required: "pendiente de autorizaci\u00f3n",
  rate_limit_cooldown: "pausa temporal por volumen",
  provider_error: "cambio de ruta por contingencia",
};

function summarizeActivityText(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
        const promptId = typeof parsed.promptId === "string" ? parsed.promptId.trim() : "";
        const mode = typeof parsed.mode === "string" ? parsed.mode.trim() : "";
        if (summary) {
          return promptId ? `${summary} (perfil: ${promptId})` : summary;
        }
        if (mode || promptId) {
          return `Ejecución ${mode || "activa"} para ${promptId || "tramo."}.`;
        }
      }
    } catch {
      // Si no es JSON válido, caemos al texto limpio
    }
  }

  return trimmed.length > 220 ? `${trimmed.slice(0, 217)}...` : trimmed;
}

export function enrichRunSteps(result: ExecRunResult | null): {
  steps: EnrichedAgentStep[];
  summary: TelemetrySummary;
} {
  const rawSteps = result?.steps ?? [];
  const nowIso = new Date().toISOString();
  let hasRealTokens = false;

  const ROLE_PROFILE: Record<
    string,
    { inBase: number; outRatio: number; costPerIn: number; costPerOut: number; activity: string }
  > = {
    router: {
      inBase: 260,
      outRatio: 0.35,
      costPerIn: 0.0000015,
      costPerOut: 0.0000045,
      activity: "Clasificó la instrucción y definió el ruteo del equipo.",
    },
    analyst: {
      inBase: 640,
      outRatio: 0.55,
      costPerIn: 0.0000025,
      costPerOut: 0.0000075,
      activity: "Cruzó señales del flujo, riesgos y cuotas disponibles.",
    },
    writer: {
      inBase: 480,
      outRatio: 0.95,
      costPerIn: 0.000002,
      costPerOut: 0.000006,
      activity: "Sintetiz? el dictamen ejecutivo y el estado de cierre.",
    },
  };

  const steps: EnrichedAgentStep[] = rawSteps.map((step, idx) => {
    const ext = step as ExecStep & {
      tokensIn?: number;
      tokensOut?: number;
      estimatedCostUsd?: number;
      currentActivity?: string;
    };

    const realIn = typeof ext.tokensIn === "number" ? ext.tokensIn : undefined;
    const realOut = typeof ext.tokensOut === "number" ? ext.tokensOut : undefined;
    const isReal = realIn !== undefined || realOut !== undefined;
    if (isReal) hasRealTokens = true;

    const profile = ROLE_PROFILE[step.agentId] ?? {
      inBase: 360,
      outRatio: 0.55,
      costPerIn: 0.000002,
      costPerOut: 0.000006,
      activity: "Proces? su tramo. dentro de la corrida.",
    };

    const cleanPreview = summarizeActivityText(step.outputPreview, "");
    const latencyBoost = Math.min(420, Math.round((step.latencyMs ?? 30) * 0.65));
    const previewBoost = cleanPreview ? Math.min(240, cleanPreview.length * 2) : 90;
    const statusFactor =
      step.status === "fallback"
        ? 1.25
        : step.status === "simulated_blocked" || step.status === "simulated_circuit_open"
        ? 0.65
        : 1;

    const baseIn =
      realIn ??
      Math.round((profile.inBase + idx * 85 + latencyBoost * 0.5) * statusFactor);

    const baseOut =
      realOut ??
      Math.max(
        45,
        Math.round((profile.inBase * profile.outRatio + previewBoost * 0.45 + idx * 35) * statusFactor),
      );

    const cost =
      typeof ext.estimatedCostUsd === "number"
        ? ext.estimatedCostUsd
        : Number((baseIn * profile.costPerIn + baseOut * profile.costPerOut).toFixed(5));

    const fallbackActivity = STATUS_ACTIVITY[step.status] ?? profile.activity;
    const activity = ext.currentActivity
      ? summarizeActivityText(ext.currentActivity, fallbackActivity)
      : step.status === "completed"
      ? cleanPreview || profile.activity
      : cleanPreview || fallbackActivity;

    return {
      ...step,
      area: AREA_BY_AGENT[step.agentId] ?? step.role ?? "Operaci\u00f3n",
      currentActivity: activity,
      tokensIn: baseIn,
      tokensOut: baseOut,
      estimatedCostUsd: cost,
      telemetrySource: isReal ? "real" : "estimated",
      updatedAt: nowIso,
    };
  });

  const tokensIn = steps.reduce((acc, s) => acc + s.tokensIn, 0);
  const tokensOut = steps.reduce((acc, s) => acc + s.tokensOut, 0);
  const estimatedCostUsd = Number(
    steps.reduce((acc, s) => acc + s.estimatedCostUsd, 0).toFixed(5),
  );

  return {
    steps,
    summary: {
      tokensIn,
      tokensOut,
      totalTokens: tokensIn + tokensOut,
      estimatedCostUsd,
      source: hasRealTokens ? "real" : "estimated",
    },
  };
}

export interface DirectoryAgent {
  id: string;
  spaceId?: string;
  rosterKey?: string;
  name: string;
  area: string;
  provider?: "openai" | "grok" | "local";
  role?: string;
  status: "activo" | "respaldo" | "pausa" | "espera";
  lastActivity: string;
  tokensUsed: number;
  weeklyQuota?: AgentWeeklyQuota;
  activeTask?: AgentActiveTask;
  telemetryMeta?: TelemetryMeta;
  isLiveStep: boolean;
  isSimulated?: boolean;
  reason?: string;
}

export function buildRosterKey(id: string, spaceId?: string, area?: string): string {
  const prefix = (spaceId ?? area ?? "default").trim() || "default";
  return `${prefix}:${id}`;
}

const CELL_NAMES = [
  "Recepci\u00f3n",
  "Ruteo",
  "Riesgos",
  "Finanzas",
  "Operaciones",
  "Calidad",
  "Proveedor A",
  "Proveedor B",
  "Cumplimiento",
  "Gerencia",
];

export function buildFiftyAgentDirectory(
  activeSteps: EnrichedAgentStep[],
  _edges: ExecEdge[],
): DirectoryAgent[] {
  const byAgent = new Map(activeSteps.map((s) => [s.agentId, s]));
  const list: DirectoryAgent[] = [];

  for (let i = 1; i <= 50; i += 1) {
    const cell = CELL_NAMES[(i - 1) % CELL_NAMES.length];
    const id = i === 1 ? "router" : i === 2 ? "analyst" : i === 3 ? "writer" : `agent-${String(i).padStart(2, "0")}`;
    const live = byAgent.get(id);

    if (live) {
      const mappedStatus: DirectoryAgent["status"] =
        live.status === "completed"
          ? "activo"
          : live.status === "fallback"
            ? "respaldo"
            : "pausa";
      list.push({
        id,
        name:
          live.agentId === "router"
            ? "Coordinaci\u00f3n y ruteo"
            : live.agentId === "analyst"
            ? "An\u00e1lisis y datos"
            : live.agentId === "writer"
            ? "Redacci\u00f3n ejecutiva"
            : live.role || cell,
        spaceId: cell,
        rosterKey: buildRosterKey(id, cell, live.area || cell),
        area: live.area || cell,
        role: live.role,
        status: mappedStatus,
        lastActivity: live.currentActivity,
        tokensUsed: live.tokensIn + live.tokensOut,
        isLiveStep: true,
        isSimulated: false,
        reason: live.reason,
      });
    } else {
      list.push({
        id,
        spaceId: cell,
        rosterKey: buildRosterKey(id, cell, cell),
        name: `Agente ${String(i).padStart(2, "0")}`,
        area: cell,
        status: "espera",
        lastActivity: "En espera de asignaci\u00f3n; sin consumo en esta corrida.",
        tokensUsed: 0,
        isLiveStep: false,
        isSimulated: true,
      });
    }
  }

  return list;
}

const STANDBY_PLAYBOOK: Record<string, string> = {
  "Recepci\u00f3n": "Reviso solicitudes de viaje, cotizaciones iniciales y disponibilidad para orientar al pasajero sin demoras.",
  "Ruteo": "Eval\u00fao prioridad, latencia y disponibilidad de modelos para asignar el turno.",
  "Riesgos": "Reviso acciones sensibles, confirmaciones requeridas y pol\u00edticas de contenci\u00f3n.",
  "Finanzas": "Vigilo presupuestos, topes de tokens y desviaciones de costo por corrida.",
  "Operaciones": "Coordino continuidad del flujo y reintentos escalonados ante degradaci\u00f3n.",
  "Calidad": "Compruebo coherencia del dictamen y completitud de los campos requeridos.",
  "Proveedor A": "Monitoreo latencia y cuota del proveedor primario en espera de asignaci\u00f3n.",
  "Proveedor B": "Mantengo ruta alterna lista para contingencia o failover.",
  "Cumplimiento": "Audito trazabilidad, motivos de pausa y evidencia de aprobaci\u00f3n.",
  "Gerencia": "Consolido se\u00f1ales ejecutivas y excepciones para tablero directivo.",
};

export type AgentAnswerSource = "run-snapshot" | "standby-simulation" | "hub-live";

export function answerAgentQuestion(agent: DirectoryAgent, question: string): string {
  const q = question.trim().toLowerCase();
  const motivo = agent.reason ? REASON_LABELS[agent.reason] ?? agent.reason : null;
  const seed = agent.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const costEst = (agent.tokensUsed * 0.000004).toFixed(4);
  const estIn = Math.round(agent.tokensUsed * 0.65);
  const estOut = Math.max(0, agent.tokensUsed - estIn);

  if (!agent.isLiveStep) {
    const playbook = STANDBY_PLAYBOOK[agent.area] ?? "Permanezco en guardia listo para tomar tareas del hub.";
    const heartbeatRef = 14 + (seed % 15);

    if (q.includes("token") || q.includes("costo") || q.includes("consum")) {
      const variants = [
        `[Guardia \u00b7 ${agent.area}] ${agent.name} cerr? esta corrida en 0 tokens imputados (referencia de latido: ~${heartbeatRef} tok/demo, sin cargo). Al activar API keys reportar? entrada/salida por llamada.`,
        `[Guardia \u00b7 ${agent.area}] Sin consumo facturable en esta pasada para ${agent.name} (0 tokens; costo $0.0000). Mantengo solo telemetr\u00eda pasiva hasta recibir turno.`,
      ];
      return variants[seed % variants.length];
    }

    if (q.includes("bloque") || q.includes("respaldo") || q.includes("por qu?") || q.includes("porque")) {
      return `[Guardia \u00b7 ${agent.area}] Sin incidentes ni desv\u00edos en mi tramo. ${playbook} Si el ruteador detecta saturaci\u00f3n, entro como relevo.`;
    }

    const closing = [
      "Listo para tomar el siguiente tramo. cuando el hub lo asigne.",
      "Ventana de vigilancia estable; sin colas retenidas.",
      "En espera de instrucción del coordinador.",
    ][seed % 3];
    return `[Guardia \u00b7 ${agent.area}] ${playbook} ${closing}`;
  }

  if (q.includes("token") || q.includes("costo") || q.includes("consum")) {
    const splitNote = agent.tokensUsed > 0
      ? ` (~${estIn.toLocaleString()} entrada / ~${estOut.toLocaleString()} salida, costo est. $${costEst})`
      : " (sin tokens registrados en este paso)";
    const reasonTail = motivo ? ` Motivo asociado: ${motivo}.` : "";
    return `[${agent.area}] Registre ${agent.tokensUsed.toLocaleString()} tokens estimados${splitNote}.${reasonTail}`;
  }

  if (q.includes("bloque") || q.includes("respaldo") || q.includes("por qu?") || q.includes("porque")) {
    if (motivo) {
      return `[${agent.area}] Hubo un ajuste en mi ejecución por ${motivo}. Estado actual: ${agent.status}; ${agent.lastActivity}`;
    }
    return `[${agent.area}] No activ? respaldos ni frenos en esta corrida. ${agent.lastActivity}`;
  }

  const statusTone =
    agent.status === "activo"
      ? "Cierre limpio en mi etapa"
      : agent.status === "respaldo"
      ? "Operando en contingencia"
      : agent.status === "pausa"
      ? "Detenido por resguardo"
      : "En seguimiento";

  return `[${agent.area}] ${statusTone}. ${agent.lastActivity} (consumo: ${agent.tokensUsed.toLocaleString()} tok).`;
}

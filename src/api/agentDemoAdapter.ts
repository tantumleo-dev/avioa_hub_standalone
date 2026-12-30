export type AgentSandboxPreset = "triage" | "followup" | "escalation";

export interface AgentSandboxRun {
  agentId: string;
  preset: AgentSandboxPreset;
  prompt: string;
  reply: string;
  route: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  confidence: number;
  source: "demo" | "live";
  executedAt: string;
}

export interface AgentSandboxInput {
  agentId: string;
  agentName: string;
  area: string;
  status: string;
  preset: AgentSandboxPreset;
  customPrompt?: string;
}

export function runAgentDemoSimulation(input: AgentSandboxInput): AgentSandboxRun {
  const defaultPrompt =
    input.preset === "triage"
      ? "Clasificar solicitud entrante y validar campos obligatorios"
      : input.preset === "followup"
        ? "Ejecutar seguimiento puntual y registrar siguiente paso"
        : "Detectar bloqueo y preparar ruta de respaldo";
  const prompt = (input.customPrompt ?? "").trim() || defaultPrompt;
  const seed = (input.agentId.length * 41 + input.area.length * 17 + prompt.length * 13) % 100;
  const promptTokens = 135 + (seed % 140);
  const completionTokens = 85 + ((seed * 3) % 190);
  const latencyMs = 160 + (seed % 240);
  const confidence = Number((0.85 + (seed % 13) * 0.01).toFixed(2));
  const route = input.preset === "escalation" ? "respaldo-aislado" : "autonomo-directo";
  const reply =
    input.preset === "triage"
      ? `[${input.agentName} · ${input.area}] Contexto validado para "${prompt}". Sin dependencia de cola grupal.`
      : input.preset === "followup"
        ? `[${input.agentName} · ${input.area}] Seguimiento listo para "${prompt}" con continuidad aislada.`
        : `[${input.agentName} · ${input.area}] Riesgo detectado en "${prompt}"; respaldo preparado sin afectar otros agentes.`;
  return {
    agentId: input.agentId,
    preset: input.preset,
    prompt,
    reply,
    route,
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    latencyMs,
    confidence,
    source: "demo",
    executedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}
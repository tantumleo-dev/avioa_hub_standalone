export type AgentRole = 'router' | 'specialist';
export type ProviderName = 'openai' | 'grok';

export type StepStatus =
  | 'completed'
  | 'fallback'
  | 'simulated_blocked'
  | 'simulated_circuit_open'
  | 'error';

export type BlockReason =
  | 'kill_switch_env'
  | 'rate_limit_cooldown'
  | 'provider_error'
  | 'risk_confirmation_required';

export interface PreviewNode {
  id: string;
  agentId: string;
  promptId: string;
  label: string;
  domain: string;
  role: AgentRole;
  provider: ProviderName;
  riskLevel: string;
  configured: boolean;
  killSwitchEnabled: boolean;
  circuitOpen: boolean;
  status: string;
}

export interface GraphEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  kind: 'handoff' | 'guard_block' | string;
  status: 'idle' | 'active' | 'blocked' | string;
}

export interface PreviewResponse {
  generatedAt: string;
  nodes: PreviewNode[];
  edges: GraphEdge[];
}

export interface RunStep {
  stepId: string;
  parentStepId?: string;
  promptId: string;
  agentId: string;
  role: AgentRole;
  provider: ProviderName;
  model?: string;
  status: StepStatus;
  reason?: BlockReason;
  retryAfterSeconds?: number;
  latencyMs: number;
  outputPreview?: string;
}

export interface RunRequest {
  entryPromptId: string;
  conversationId?: string;
  input: string;
  confirmHighRisk: boolean;
  budget?: { maxSteps?: number };
}

export interface RunResponse {
  runId: string;
  conversationId: string;
  status: 'completed' | 'partial' | 'simulated_circuit_open' | 'simulated_blocked' | 'error';
  finalOutput?: string;
  steps: RunStep[];
  edges: GraphEdge[];
}

export interface ApiErrorPayload {
  statusCode: number;
  error?: string;
  message: string;
  path?: string;
  timestamp?: string;
}

export type QuotaSource = "backend_exact" | "internal_quota" | "estimated" | "simulated";
export type QuotaAlertLevel = "ok" | "aviso" | "critico" | "agotado";

export interface AgentWeeklyQuota {
  limitTokens: number;
  usedTokens: number;
  remainingTokens: number;
  usageRatio: number;
  resetAt?: string;
  source: QuotaSource;
  alertLevel: QuotaAlertLevel;
}

export type CustomerTaskChannel = "bitrix" | "telegram" | "whatsapp" | "email" | "webchat" | "crm" | "voice";
export type CustomerTaskPriority = "baja" | "media" | "alta" | "urgente";
export type CustomerTaskState = "asignada" | "en_curso" | "espera_cliente" | "bloqueada" | "completada";

export interface AgentActiveTask {
  taskId: string;
  queue: string;
  channel: CustomerTaskChannel;
  priority: CustomerTaskPriority;
  state: CustomerTaskState;
  startedAt: string;
  slaDeadlineAt?: string;
  externalRef?: string;
  summary?: string;
}

export type TelemetryTransport = "live_stream" | "polling" | "snapshot" | "simulated";

export interface TelemetryMeta {
  sequence: number;
  updatedAt: string;
  transport: TelemetryTransport;
  isStale?: boolean;
}

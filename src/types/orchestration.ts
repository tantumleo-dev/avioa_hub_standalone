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

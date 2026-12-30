import type { DirectoryAgent } from "./agentSimulation";
import type {
  AgentActiveTask,
  AgentWeeklyQuota,
  QuotaAlertLevel,
  QuotaSource,
  TelemetryMeta,
} from "../types/orchestration";

export interface WeeklyQuotaInput {
  limitTokens: number;
  usedTokens: number;
  resetAt?: string;
  source: QuotaSource;
}

export function resolveQuotaAlertLevel(limitTokens: number, remainingTokens: number, usageRatio: number): QuotaAlertLevel {
  if (limitTokens > 0 && remainingTokens <= 0) return "agotado";
  if (usageRatio >= 0.9) return "critico";
  if (usageRatio >= 0.75) return "aviso";
  return "ok";
}

export function buildWeeklyQuota(input: WeeklyQuotaInput): AgentWeeklyQuota {
  const limitTokens = Number.isFinite(input.limitTokens) ? Math.max(0, Math.floor(input.limitTokens)) : 0;
  const usedTokens = Number.isFinite(input.usedTokens) ? Math.max(0, Math.floor(input.usedTokens)) : 0;
  const remainingTokens = limitTokens > 0 ? Math.max(0, limitTokens - usedTokens) : 0;
  const usageRatio = limitTokens > 0 ? Math.min(1, usedTokens / limitTokens) : 0;
  const alertLevel = resolveQuotaAlertLevel(limitTokens, remainingTokens, usageRatio);

  return {
    limitTokens,
    usedTokens,
    remainingTokens,
    usageRatio,
    resetAt: input.resetAt,
    source: input.source,
    alertLevel,
  };
}

export function isTelemetryStale(meta: TelemetryMeta, maxAgeMs: number, nowMs = Date.now()): boolean {
  const updatedMs = Date.parse(meta.updatedAt);
  if (!Number.isFinite(updatedMs)) return true;
  return nowMs - updatedMs > Math.max(0, maxAgeMs);
}

export function shouldAcceptTelemetryUpdate(prev: TelemetryMeta | null | undefined, next: TelemetryMeta): boolean {
  if (!prev) return true;
  if (next.sequence < prev.sequence) return false;
  if (next.sequence > prev.sequence) return true;

  const prevMs = Date.parse(prev.updatedAt);
  const nextMs = Date.parse(next.updatedAt);
  if (Number.isFinite(prevMs) && Number.isFinite(nextMs)) {
    return nextMs >= prevMs;
  }
  return true;
}

export type QuotaUpdateMode =
  | { mode: "exact_used"; usedTokens: number; limitTokens?: number; resetAt?: string; source?: QuotaSource }
  | { mode: "run_delta"; deltaTokens: number; limitTokens?: number; resetAt?: string; source?: QuotaSource };

export interface ReconcileAgentTelemetryInput {
  agent: DirectoryAgent;
  nextMeta: TelemetryMeta;
  nextTask?: AgentActiveTask;
  quotaUpdate?: QuotaUpdateMode;
  maxAgeMs?: number;
  nowMs?: number;
}

export type ReconcileDecisionReason =
  | "accepted"
  | "stale_sequence"
  | "duplicate_or_older_timestamp";

export interface ReconcileAgentTelemetryResult {
  accepted: boolean;
  reason: ReconcileDecisionReason;
  agent: DirectoryAgent;
}

export function reconcileAgentTelemetry(input: ReconcileAgentTelemetryInput): ReconcileAgentTelemetryResult {
  const { agent, nextMeta, nextTask, quotaUpdate, maxAgeMs = 120_000, nowMs = Date.now() } = input;
  const prevMeta = agent.telemetryMeta;

  if (prevMeta && nextMeta.sequence < prevMeta.sequence) {
    return { accepted: false, reason: "stale_sequence", agent };
  }

  if (prevMeta && nextMeta.sequence === prevMeta.sequence) {
    const prevMs = Date.parse(prevMeta.updatedAt);
    const nextMs = Date.parse(nextMeta.updatedAt);
    if (!Number.isFinite(prevMs) || !Number.isFinite(nextMs) || nextMs <= prevMs) {
      return { accepted: false, reason: "duplicate_or_older_timestamp", agent };
    }
  }

  const isStale = isTelemetryStale(nextMeta, maxAgeMs, nowMs);
  const reconciledMeta: TelemetryMeta = { ...nextMeta, isStale };

  let nextQuota = agent.weeklyQuota;
  if (quotaUpdate) {
    const baseLimit = quotaUpdate.limitTokens ?? agent.weeklyQuota?.limitTokens ?? 0;
    const baseResetAt = quotaUpdate.resetAt ?? agent.weeklyQuota?.resetAt;
    const baseSource = quotaUpdate.source ?? agent.weeklyQuota?.source ?? "internal_quota";
    const nextUsed =
      quotaUpdate.mode === "exact_used"
        ? quotaUpdate.usedTokens
        : (agent.weeklyQuota?.usedTokens ?? 0) + quotaUpdate.deltaTokens;

    nextQuota = buildWeeklyQuota({
      limitTokens: baseLimit,
      usedTokens: nextUsed,
      resetAt: baseResetAt,
      source: baseSource,
    });
  }

  const updatedAgent: DirectoryAgent = {
    ...agent,
    activeTask: nextTask !== undefined ? nextTask : agent.activeTask,
    weeklyQuota: nextQuota,
    telemetryMeta: reconciledMeta,
  };

  return { accepted: true, reason: "accepted", agent: updatedAgent };
}

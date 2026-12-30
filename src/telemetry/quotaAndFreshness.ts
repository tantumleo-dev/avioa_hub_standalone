import type {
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

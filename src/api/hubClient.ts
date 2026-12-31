import type { ApiErrorPayload, PreviewResponse, RunRequest, RunResponse } from '../types/orchestration';

export class HubApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly payload?: ApiErrorPayload,
  ) {
    super(message);
    this.name = 'HubApiError';
  }
}

export type TaskDispatchChannel = "bitrix" | "telegram" | "whatsapp" | "email" | "webchat" | "crm" | "voice";
export type TaskDispatchPriority = "baja" | "media" | "alta" | "critica";

export interface AssignTaskRequest {
  channel: TaskDispatchChannel;
  externalRef: string;
  queue?: string;
  priority?: TaskDispatchPriority;
  targetAgentId?: string;
  summary?: string;
  idempotencyKey?: string;
}

export interface ReassignTaskRequest {
  taskId: string;
  fromAgentId?: string;
  toAgentId: string;
  reason?: string;
  idempotencyKey?: string;
}

export interface CancelTaskRequest {
  taskId: string;
  reason?: string;
  idempotencyKey?: string;
}

export interface TaskDispatchResponse {
  accepted: boolean;
  duplicate?: boolean;
  taskId: string;
  status: "asignada" | "reasignada" | "cancelada" | "en_cola";
  idempotencyKey: string;
  assignedAgentId?: string;
}

export interface HubHealthResponse {
  ok: boolean;
  status: number;
  latencyMs: number;
}

export interface HubClientOptions {
  timeoutMs?: number;
}

export function buildDispatchIdempotencyKey(
  action: "assign" | "reassign" | "cancel",
  scopeKey: string,
): string {
  const cleanScope = scopeKey.trim().replace(/\s+/g, "_");
  return `avioa:${action}:${cleanScope}`;
}

function resolveDefaultTimeoutMs(): number {
  const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_TIMEOUT_MS;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 8000;
}

export function createHubClient(baseUrl = '', options: HubClientOptions = {}) {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? resolveDefaultTimeoutMs();

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const url = normalizedBase ? `${normalizedBase}${path}` : path;

    try {
      const res = await fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
      });

      if (!res.ok) {
        let payload: ApiErrorPayload | undefined;
        try {
          payload = (await res.json()) as ApiErrorPayload;
        } catch {
          // Respuesta sin cuerpo JSON (p. ej. 429 vacio)
        }
        throw new HubApiError(
          res.status,
          payload?.message ?? `Error HTTP ${res.status} en ${path}`,
          payload,
        );
      }

      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof HubApiError) {
        throw err;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new HubApiError(408, `Tiempo de espera agotado (${timeoutMs}ms) en ${path}`);
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  }

  return {
    async health(): Promise<HubHealthResponse> {
      const started = performance.now();
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeoutMs);
      const url = normalizedBase ? `${normalizedBase}/health` : '/health';

      try {
        const res = await fetch(url, { method: 'GET', signal: controller.signal });
        const latencyMs = Math.round(performance.now() - started);
        if (!res.ok) {
          throw new HubApiError(res.status, `Error HTTP ${res.status} en /health`);
        }
        return { ok: true, status: res.status, latencyMs };
      } catch (err) {
        if (err instanceof HubApiError) {
          throw err;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new HubApiError(408, `Tiempo de espera agotado (${timeoutMs}ms) en /health`);
        }
        throw err;
      } finally {
        window.clearTimeout(timer);
      }
    },
    getPreview(entryAgentId = 'router', maxSteps = 6): Promise<PreviewResponse> {
      const qs = new URLSearchParams({
        entryAgentId,
        maxSteps: String(maxSteps),
      });
      return request<PreviewResponse>(`/orchestration/multi-agent/preview?${qs.toString()}`);
    },
    run(body: RunRequest): Promise<RunResponse> {
      return request<RunResponse>('/orchestration/multi-agent/run', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    assignTask(body: AssignTaskRequest): Promise<TaskDispatchResponse> {
      const key = body.idempotencyKey ?? buildDispatchIdempotencyKey("assign", `${body.channel}:${body.externalRef}`);
      return request<TaskDispatchResponse>('/orchestration/tasks/assign', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...body, idempotencyKey: key }),
      });
    },
    reassignTask(body: ReassignTaskRequest): Promise<TaskDispatchResponse> {
      const key = body.idempotencyKey ?? buildDispatchIdempotencyKey("reassign", `${body.taskId}:${body.toAgentId}`);
      return request<TaskDispatchResponse>('/orchestration/tasks/reassign', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...body, idempotencyKey: key }),
      });
    },
    cancelTask(body: CancelTaskRequest): Promise<TaskDispatchResponse> {
      const key = body.idempotencyKey ?? buildDispatchIdempotencyKey("cancel", body.taskId);
      return request<TaskDispatchResponse>('/orchestration/tasks/cancel', {
        method: 'POST',
        headers: { 'Idempotency-Key': key },
        body: JSON.stringify({ ...body, idempotencyKey: key }),
      });
    },
  };
}
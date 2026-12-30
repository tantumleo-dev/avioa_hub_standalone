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

export function buildDispatchIdempotencyKey(
  action: "assign" | "reassign" | "cancel",
  scopeKey: string,
): string {
  const cleanScope = scopeKey.trim().replace(/\s+/g, "_");
  return `avioa:${action}:${cleanScope}`;
}

export function createHubClient(baseUrl = 'http://127.0.0.1:3000') {
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${normalizedBase}${path}`, {
      ...init,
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
        // Respuesta sin cuerpo JSON (p. ej. 429 vacío)
      }
      throw new HubApiError(
        res.status,
        payload?.message ?? `Error HTTP ${res.status} en ${path}`,
        payload,
      );
    }

    return (await res.json()) as T;
  }

  return {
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

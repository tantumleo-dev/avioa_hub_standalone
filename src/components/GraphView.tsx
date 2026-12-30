import {
  Activity,
  ArrowRight,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { GraphEdge, PreviewNode, RunStep } from '../types/orchestration';

interface GraphViewProps {
  nodes: PreviewNode[];
  edges: GraphEdge[];
  steps: RunStep[];
}

const GRAPH_STATUS_LABELS: Record<string, string> = {
  completed: "Completado",
  ok: "Completado",
  fallback: "Respaldo activo",
  partial: "Parcial",
  error: "Con incidencia",
  blocked: "Bloqueado por seguridad",
  paused: "En pausa",
  provider_error: "Cambio de ruta por contingencia",
};

function formatGraphStatus(status: string): string {
  return GRAPH_STATUS_LABELS[status] ?? status;
}

export function GraphView({ nodes, edges, steps }: GraphViewProps) {
  const stepByAgent = new Map(steps.map((s) => [s.agentId, s]));

  return (
    <section className="card">
      <div className="card-header">
        <h2 className="inline-flex items-center gap-2">
          <Activity size={18} aria-hidden="true" />
          <span>Grafo de orquestación</span>
        </h2>
        <span className="muted">{nodes.length} nodos · {edges.length} aristas</span>
      </div>

      <div className="graph-grid">
        {nodes.map((node, idx) => {
          const lastStep = stepByAgent.get(node.agentId);
          const effectiveStatus = lastStep?.status ?? node.status;

          return (
            <div key={node.id} className="node-wrap">
              <article className={`node-card status-${effectiveStatus}`}>
                <div className="node-top">
                  <strong>{node.label}</strong>
                  <span className="pill">{node.provider}</span>
                </div>
                <div className="node-meta">
                  <span>rol: {node.role}</span>
                  <span>riesgo: {node.riskLevel}</span>
                </div>
                <div className="node-flags">
                  <span className={`badge ${node.killSwitchEnabled ? 'warn' : 'ok'}`}>
                    {node.killSwitchEnabled ? (
                      <ShieldAlert size={12} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={12} aria-hidden="true" />
                    )}
                    <span>killSwitch: {node.killSwitchEnabled ? 'ON' : 'OFF'}</span>
                  </span>
                  <span className={`badge ${node.circuitOpen ? 'warn' : 'ok'}`}>
                    {node.circuitOpen ? (
                      <Zap size={12} aria-hidden="true" />
                    ) : (
                      <ShieldCheck size={12} aria-hidden="true" />
                    )}
                    <span>circuit: {node.circuitOpen ? 'OPEN' : 'CLOSED'}</span>
                  </span>
                </div>
                {lastStep && (
                  <div className="node-trace">
                    <span title={`estado interno: ${lastStep.status}`}>estado: <strong>{formatGraphStatus(lastStep.status)}</strong></span>
                    {lastStep.reason && <span>motivo: {lastStep.reason}</span>}
                    {typeof lastStep.retryAfterSeconds === 'number' && (
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} aria-hidden="true" />
                        <span>retry: {lastStep.retryAfterSeconds}s</span>
                      </span>
                    )}
                    <span>{lastStep.latencyMs} ms</span>
                  </div>
                )}
              </article>
              {idx < nodes.length - 1 && (
                <div className="connector" aria-hidden="true">
                  <ArrowRight size={16} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {edges.length > 0 && (
        <div className="edges-list">
          {edges.map((edge) => (
            <span key={edge.id} className={`edge-chip edge-${edge.status}`}>
              <span title={`${edge.kind}: ${edge.status}`}>{edge.sourceNodeId} → {edge.targetNodeId} ({formatGraphStatus(edge.status)})</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

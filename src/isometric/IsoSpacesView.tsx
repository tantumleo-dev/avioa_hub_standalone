import type { ExecEdge } from '../components/ExecutiveResultCard';
import { buildFiftyAgentDirectory, type EnrichedAgentStep } from '../telemetry/agentSimulation';
import { buildAreaRosterGroups } from './areaRosterLayout';
import { CheckCircle2, Clock, ShieldAlert, Minus } from 'lucide-react';
import { useMemo, useState, useEffect, useRef } from 'react';
import type { GraphEdge, PreviewNode, RunStep } from '../types/orchestration';
import {
  buildIsoScene,
  formatProviderLabel,
  formatReasonLabel,
  formatRiskLabel,
  type IsoMappedNode,
} from './space-mapper';

interface IsoSpacesViewProps {
  nodes: PreviewNode[];
  edges: GraphEdge[];
  steps: RunStep[];
  runStatus?: string;
}

interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

const TILE_W = 144;
const TILE_H = 72;
const ORIGIN_X = 520;
const ORIGIN_Y = 258;

function projectIso(gx: number, gy: number, z = 0) {
  return {
    x: ORIGIN_X + (gx - gy) * (TILE_W * 0.5),
    y: ORIGIN_Y + (gx + gy) * (TILE_H * 0.5) - z,
  };
}

function diamondPoints(cx: number, cy: number, w: number, h: number) {
  return [
    `${cx},${cy - h / 2}`,
    `${cx + w / 2},${cy}`,
    `${cx},${cy + h / 2}`,
    `${cx - w / 2},${cy}`,
  ].join(' ');
}

function statusMeta(status: string): { color: string; label: string; summary: string } {
  switch (status) {
    case 'completed':
    case 'healthy':
      return {
        color: '#22c55e',
        label: 'Operativo',
        summary: 'FuncionÃ³ con normalidad y completÃ³ su parte.',
      };
    case 'fallback':
      return {
        color: '#38bdf8',
        label: 'Respaldo',
        summary: 'Se activÃ³ un equipo alternativo automÃ¡ticamente.',
      };
    case 'simulated_circuit_open':
    case 'degraded':
      return {
        color: '#f59e0b',
        label: 'En pausa',
        summary: 'En espera temporal por lÃ­mite de consultas.',
      };
    case 'simulated_blocked':
    case 'blocked':
      return {
        color: '#ef4444',
        label: 'Bloqueado',
        summary: 'Detenido por seguridad hasta recibir autorizaciÃ³n.',
      };
    default:
      return {
        color: '#64748b',
        label: 'En espera',
        summary: 'Listo para atender una solicitud.',
      };
  }
}

function formatInspectorPreview(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        if (typeof parsed.summary === "string" && parsed.summary.trim()) {
          return parsed.summary.trim();
        }
      }
    } catch {
      // Si no es JSON v?lido, devolver texto original
    }
  }
  return trimmed.length > 220 ? `${trimmed.slice(0, 217)}...` : trimmed;
}
export function IsoSpacesView({ nodes, edges, steps, runStatus }: IsoSpacesViewProps) {
  const scene = useMemo(() => buildIsoScene(nodes, edges, steps), [nodes, edges, steps]);
  const [camera, setCamera] = useState<CameraState>({ x: 0, y: 0, zoom: 1 });
  const [selectedArea, setSelectedArea] = useState<string | null>(null);
  const directory = useMemo(() => buildFiftyAgentDirectory(steps as unknown as EnrichedAgentStep[], edges as unknown as ExecEdge[]), [steps, edges]);
  const areaGroups = useMemo(() => buildAreaRosterGroups(directory, nodes, steps, { maxVisiblePerArea: 4, selectedArea }), [directory, nodes, steps, selectedArea]);
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selectedNode: IsoMappedNode | undefined = selectedId
    ? scene.nodesById.get(selectedId)
    : undefined;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const selectedMeta = selectedNode ? statusMeta(selectedNode.effectiveStatus) : undefined;
  const friendlyReason = formatReasonLabel(selectedNode?.step?.reason);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).dataset.nodeHit === 'true') return;
    setDragOrigin({ x: e.clientX - camera.x, y: e.clientY - camera.y });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragOrigin) return;
    setCamera((prev) => ({
      ...prev,
      x: e.clientX - dragOrigin.x,
      y: e.clientY - dragOrigin.y,
    }));
  };

  const handlePointerUp = () => setDragOrigin(null);

  const resetCamera = () => setCamera({ x: 0, y: 0, zoom: 1 });
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      setCamera((prev) => ({
        ...prev,
        zoom: Math.min(1.5, Math.max(0.7, Number((prev.zoom * factor).toFixed(2)))),
      }));
    };
    el.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => el.removeEventListener("wheel", onNativeWheel);
  }, []);


  return (
    <section className="card iso-card">
      <div className="card-header iso-header">
        <div>
          <h2>Mapa de operación de agentes</h2>
          <span className="muted">
            {scene.spaces.length} áreas  · {nodes.length} integrantes  · {scene.edges.length} rutas
            {runStatus ? `  · estado: ${statusMeta(runStatus).label}` : ''}
          </span>
        </div>
        <div className="iso-controls">
          <button
            type="button"
            className="iso-zoom-btn"
            aria-label="Acercar"
            onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(1.5, Number((c.zoom + 0.12).toFixed(2))) }))}
          >
            +
          </button>
          <button
            type="button"
            className="iso-zoom-btn"
            aria-label="Alejar"
            onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.7, Number((c.zoom - 0.12).toFixed(2))) }))}><Minus size={14} aria-hidden="true" /></button>
          <button type="button" className="iso-reset-btn" onClick={resetCamera}>
            Centrar vista
          </button>
        </div>
      </div>

      <div className="iso-legend">
        <span className="legend-item"><i style={{ background: '#22c55e' }} />Operativo</span>
        <span className="legend-item"><i style={{ background: '#38bdf8' }} />Respaldo activo</span>
        <span className="legend-item"><i style={{ background: '#f59e0b' }} />En pausa</span>
        <span className="legend-item"><i style={{ background: '#ef4444' }} />Bloqueado por seguridad</span>
      </div>

      <div className="iso-area-strip" role="region" aria-label="Áreas del directorio">
        <button
          type="button"
          className={`iso-area-chip ${selectedArea === null ? "is-active" : ""}`}
          onClick={() => setSelectedArea(null)}
        >
          <span>Todas las áreas</span>
          <strong>{directory.length}</strong>
        </button>
        {areaGroups.map((group) => {
          const isSelected = selectedArea === group.area;
          return (
            <button
              key={group.area}
              type="button"
              className={`iso-area-chip ${isSelected ? "is-active" : ""}`}
              onClick={() => setSelectedArea((prev) => (prev === group.area ? null : group.area))}
              title={`${group.area}: ${group.activeCount} activos, ${group.backupCount} respaldo, ${group.pausedCount} pausa`}
            >
              <span>{group.area}</span>
              <strong>{group.total}</strong>
              {group.overflowCount > 0 && (
                <span className="iso-area-overflow">+{group.overflowCount}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="iso-stage-wrap">
        <svg ref={svgRef}
          className="iso-svg"
          viewBox="0 0 1040 520"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <marker id="arrow-ok" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" />
            </marker>
            <marker id="arrow-block" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#ef4444" />
            </marker>
          </defs>

          <g transform={`translate(${camera.x + 520}, ${camera.y + 260}) scale(${camera.zoom}) translate(-520, -260)`}>
            {scene.spaces.map((space) => {
              const base = projectIso(space.gridX, space.gridY, 0);
              const slabW = 286;
              const slabH = 144;
              const depth = 16;

              return (
                <g key={space.id}>
                  <polygon
                    points={diamondPoints(base.x, base.y + depth, slabW, slabH)}
                    fill="#091322"
                    stroke="#1e3a5f"
                    strokeWidth={1}
                  />
                  <polygon
                    points={diamondPoints(base.x, base.y, slabW, slabH)}
                    fill="#11223b"
                    stroke="#335c8a"
                    strokeWidth={1.6}
                  />
                  <text x={base.x} y={base.y + space.labelOffsetY} textAnchor="middle" className="iso-space-title">
                    {space.title}
                  </text>
                  <text x={base.x} y={base.y + space.labelOffsetY + 16} textAnchor="middle" className="iso-space-sub">
                    {space.subtitle}
                  </text>
                </g>
              );
            })}

            {scene.edges.map(({ edge, from, to, effectiveStatus }) => {
              const fromSpace = scene.spaces.find((s) => s.nodes.some((n) => n.node.id === from.node.id));
              const toSpace = scene.spaces.find((s) => s.nodes.some((n) => n.node.id === to.node.id));
              const p1 = projectIso(
                (fromSpace?.gridX ?? 0) + from.localX * 0.3,
                (fromSpace?.gridY ?? 0) + from.localY * 0.3,
                20,
              );
              const p2 = projectIso(
                (toSpace?.gridX ?? 0) + to.localX * 0.3,
                (toSpace?.gridY ?? 0) + to.localY * 0.3,
                20,
              );
              const isBlocked = effectiveStatus === 'blocked' || edge.kind === 'guard_block';
              const stroke = isBlocked ? '#ef4444' : statusMeta(effectiveStatus).color;

              return (
                <line
                  key={edge.id}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={stroke}
                  strokeWidth={isBlocked ? 3 : 2.4}
                  strokeDasharray={isBlocked ? '7 5' : undefined}
                  markerEnd={isBlocked ? 'url(#arrow-block)' : 'url(#arrow-ok)'}
                  opacity={0.92}
                />
              );
            })}

            {scene.spaces.flatMap((space) =>
              space.nodes.map((item) => {
                const pos = projectIso(
                  space.gridX + item.localX * 0.3,
                  space.gridY + item.localY * 0.3,
                  18,
                );
                const meta = statusMeta(item.effectiveStatus);
                const isSelected = selectedId === item.node.id || selectedId === item.node.agentId;

                return (
                  <g
                    key={item.node.id}
                    data-node-hit="true"
                    className="iso-node"
                    onClick={() => setSelectedId(item.node.id)}
                  >
                    <polygon
                      points={diamondPoints(pos.x, pos.y + 8, 112, 54)}
                      fill="#07101d"
                      opacity={0.7}
                    />
                    <polygon
                      points={diamondPoints(pos.x, pos.y, 112, 54)}
                      fill="#182c4a"
                      stroke={isSelected ? '#f8fafc' : meta.color}
                      strokeWidth={isSelected ? 2.8 : 2}
                    />
                    <circle cx={pos.x - 36} cy={pos.y} r={5} fill={meta.color} />
                    <text x={pos.x + 4} y={pos.y + 4} textAnchor="middle" className="iso-node-label">
                      {item.displayName}
                    </text>
                  </g>
                );
              }),
            )}
          </g>
        </svg>

        <aside className="iso-inspector">
          <h3>Detalle del equipo</h3>
          {selectedNode && selectedMeta ? (
            <div className="iso-inspector-body">
              <div className="iso-status-pill" style={{ borderColor: selectedMeta.color, color: selectedMeta.color }}>
                {selectedNode.step?.status === 'simulated_blocked' || selectedNode.step?.status === 'simulated_circuit_open' ? (
                  <ShieldAlert size={13} aria-hidden="true" />
                ) : selectedNode.step?.status === 'completed' ? (
                  <CheckCircle2 size={13} aria-hidden="true" />
                ) : (
                  <Clock size={13} aria-hidden="true" />
                )}
                <span>{selectedMeta.label}</span>
              </div>
              <p className="iso-summary">{selectedMeta.summary}</p>
              <div className="iso-kv"><strong>Rol:</strong> {selectedNode.displayName}</div>
              <div className="iso-kv"><strong>Asignación:</strong> {formatProviderLabel(selectedNode.node.provider)}</div>
              <div className="iso-kv"><strong>Cobertura:</strong> {formatRiskLabel(selectedNode.node.riskLevel)}</div>
              {friendlyReason && (
                <div className="iso-kv"><strong>Observación:</strong> {friendlyReason}</div>
              )}
              {typeof selectedNode.step?.retryAfterSeconds === 'number' && (
                <div className="iso-kv inline-flex items-center gap-1">
                  <Clock size={13} aria-hidden="true" />
                  <strong>Reintento estimado:</strong> {selectedNode.step.retryAfterSeconds} s
                </div>
              )}
              {selectedNode.step?.outputPreview && (
                <p className="iso-preview">{formatInspectorPreview(selectedNode.step.outputPreview)}</p>
              )}
            </div>
          ) : (
            <p className="muted">Haz clic en cualquier integrante del mapa para ver su estado y explicación.</p>
          )}
        </aside>
      </div>
    </section>
  );
}

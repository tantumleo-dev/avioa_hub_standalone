import { useMemo, useState } from 'react';
import type { GraphEdge, PreviewNode, RunStep } from '../types/orchestration';
import { buildIsoScene, type IsoMappedNode } from './space-mapper';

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

const TILE_W = 128;
const TILE_H = 64;
const ORIGIN_X = 540;
const ORIGIN_Y = 190;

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

function statusColor(status: string) {
  switch (status) {
    case 'completed':
    case 'healthy':
      return '#22c55e';
    case 'fallback':
      return '#38bdf8';
    case 'simulated_circuit_open':
    case 'degraded':
      return '#f59e0b';
    case 'simulated_blocked':
    case 'blocked':
      return '#ef4444';
    default:
      return '#64748b';
  }
}

export function IsoSpacesView({ nodes, edges, steps, runStatus }: IsoSpacesViewProps) {
  const scene = useMemo(() => buildIsoScene(nodes, edges, steps), [nodes, edges, steps]);
  const [camera, setCamera] = useState<CameraState>({ x: 0, y: 0, zoom: 1 });
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selectedNode: IsoMappedNode | undefined = selectedId
    ? scene.nodesById.get(selectedId)
    : undefined;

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

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setCamera((prev) => ({
      ...prev,
      zoom: Math.min(1.8, Math.max(0.55, Number((prev.zoom * factor).toFixed(2)))),
    }));
  };

  const resetCamera = () => setCamera({ x: 0, y: 0, zoom: 1 });

  return (
    <section className="card iso-card">
      <div className="card-header">
        <div>
          <h2>Espacios isométricos 2D</h2>
          <span className="muted">
            {scene.spaces.length} espacios · {nodes.length} nodos · {scene.edges.length} aristas
            {runStatus ? ` · corrida: ${runStatus}` : ''}
          </span>
        </div>
        <div className="iso-controls">
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setCamera((c) => ({ ...c, zoom: Math.min(1.8, c.zoom + 0.15) }))}
          >
            +
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setCamera((c) => ({ ...c, zoom: Math.max(0.55, c.zoom - 0.15) }))}
          >
            -
          </button>
          <button type="button" className="btn-secondary" onClick={resetCamera}>
            Centrar ({Math.round(camera.zoom * 100)}%)
          </button>
        </div>
      </div>

      <div className="iso-stage-wrap">
        <svg
          className="iso-svg"
          viewBox="0 0 1080 540"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
        >
          <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.zoom}) translate(${540 * (1 - camera.zoom)}, ${270 * (1 - camera.zoom)})`}>
            {scene.spaces.map((space) => {
              const base = projectIso(space.gridX, space.gridY, 0);
              const slabW = 280;
              const slabH = 148;
              const depth = 16;

              return (
                <g key={space.id}>
                  <polygon
                    points={diamondPoints(base.x, base.y + depth, slabW, slabH)}
                    fill="#0b172a"
                    stroke="#1e3a5f"
                    strokeWidth={1}
                  />
                  <polygon
                    points={diamondPoints(base.x, base.y, slabW, slabH)}
                    fill="#11223b"
                    stroke="#335c8a"
                    strokeWidth={1.5}
                  />
                  <text x={base.x} y={base.y - slabH / 2 - 14} textAnchor="middle" className="iso-space-title">
                    {space.title}
                  </text>
                  <text x={base.x} y={base.y - slabH / 2 + 2} textAnchor="middle" className="iso-space-sub">
                    {space.subtitle}
                  </text>
                </g>
              );
            })}

            {scene.edges.map(({ edge, from, to, effectiveStatus }) => {
              const fromSpace = scene.spaces.find((s) => s.nodes.some((n) => n.node.id === from.node.id));
              const toSpace = scene.spaces.find((s) => s.nodes.some((n) => n.node.id === to.node.id));
              const p1 = projectIso(
                (fromSpace?.gridX ?? 0) + from.localX * 0.35,
                (fromSpace?.gridY ?? 0) + from.localY * 0.35,
                22,
              );
              const p2 = projectIso(
                (toSpace?.gridX ?? 0) + to.localX * 0.35,
                (toSpace?.gridY ?? 0) + to.localY * 0.35,
                22,
              );
              const stroke = statusColor(effectiveStatus);
              const isBlocked = effectiveStatus === 'blocked' || edge.kind === 'guard_block';

              return (
                <line
                  key={edge.id}
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={stroke}
                  strokeWidth={isBlocked ? 3 : 2.2}
                  strokeDasharray={isBlocked ? '6 5' : undefined}
                  opacity={0.9}
                />
              );
            })}

            {scene.spaces.flatMap((space) =>
              space.nodes.map((item) => {
                const pos = projectIso(
                  space.gridX + item.localX * 0.35,
                  space.gridY + item.localY * 0.35,
                  18,
                );
                const color = statusColor(item.effectiveStatus);
                const isSelected = selectedId === item.node.id || selectedId === item.node.agentId;

                return (
                  <g
                    key={item.node.id}
                    data-node-hit="true"
                    className="iso-node"
                    onClick={() => setSelectedId(item.node.id)}
                  >
                    <polygon
                      points={diamondPoints(pos.x, pos.y + 8, 86, 44)}
                      fill="#09111f"
                      opacity={0.65}
                    />
                    <polygon
                      points={diamondPoints(pos.x, pos.y, 86, 44)}
                      fill="#182c4a"
                      stroke={isSelected ? '#f8fafc' : color}
                      strokeWidth={isSelected ? 2.6 : 1.8}
                    />
                    <circle cx={pos.x - 26} cy={pos.y} r={4.5} fill={color} />
                    <text x={pos.x + 2} y={pos.y + 4} textAnchor="middle" className="iso-node-label">
                      {item.node.label}
                    </text>
                  </g>
                );
              }),
            )}
          </g>
        </svg>

        <aside className="iso-inspector">
          <h3>Inspector de nodo</h3>
          {selectedNode ? (
            <div className="iso-inspector-body">
              <div className="iso-kv"><strong>Agente:</strong> {selectedNode.node.agentId}</div>
              <div className="iso-kv"><strong>Proveedor:</strong> {selectedNode.node.provider}</div>
              <div className="iso-kv"><strong>Estado:</strong> {selectedNode.effectiveStatus}</div>
              <div className="iso-kv"><strong>Riesgo:</strong> {selectedNode.node.riskLevel}</div>
              <div className="iso-kv">
                <strong>KillSwitch:</strong> {selectedNode.node.killSwitchEnabled ? 'ON' : 'OFF'}
              </div>
              <div className="iso-kv">
                <strong>Circuit:</strong> {selectedNode.node.circuitOpen ? 'OPEN' : 'CLOSED'}
              </div>
              {selectedNode.step?.reason && (
                <div className="iso-kv"><strong>Motivo:</strong> {selectedNode.step.reason}</div>
              )}
              {typeof selectedNode.step?.retryAfterSeconds === 'number' && (
                <div className="iso-kv">
                  <strong>Cooldown:</strong> {selectedNode.step.retryAfterSeconds}s
                </div>
              )}
              {selectedNode.step?.outputPreview && (
                <p className="iso-preview">{selectedNode.step.outputPreview}</p>
              )}
            </div>
          ) : (
            <p className="muted">Haz clic en un nodo isométrico para inspeccionar su traza.</p>
          )}
        </aside>
      </div>
    </section>
  );
}
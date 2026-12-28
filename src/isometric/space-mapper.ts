import type { GraphEdge, PreviewNode, ProviderName, RunStep } from '../types/orchestration';

export interface IsoSpaceGroup {
  id: string;
  title: string;
  subtitle: string;
  provider: ProviderName | 'guards';
  gridX: number;
  gridY: number;
  nodes: IsoMappedNode[];
}

export interface IsoMappedNode {
  node: PreviewNode;
  step?: RunStep;
  effectiveStatus: string;
  localX: number;
  localY: number;
}

export interface IsoMappedEdge {
  edge: GraphEdge;
  from: IsoMappedNode;
  to: IsoMappedNode;
  effectiveStatus: string;
}

export interface IsoSceneModel {
  spaces: IsoSpaceGroup[];
  edges: IsoMappedEdge[];
  nodesById: Map<string, IsoMappedNode>;
}

const SPACE_LAYOUT: Record<
  string,
  { title: string; subtitle: string; provider: ProviderName | 'guards'; gridX: number; gridY: number }
> = {
  openai: {
    title: 'Espacio · OpenAI',
    subtitle: 'Enrutamiento y síntesis',
    provider: 'openai',
    gridX: -2.2,
    gridY: -1.1,
  },
  grok: {
    title: 'Espacio · Grok',
    subtitle: 'Análisis y failover',
    provider: 'grok',
    gridX: 2.2,
    gridY: -1.1,
  },
  guards: {
    title: 'Espacio · Guardrails',
    subtitle: 'Riesgo y confirmación',
    provider: 'guards',
    gridX: 0,
    gridY: 1.65,
  },
};

export function resolveSpaceKey(node: PreviewNode): keyof typeof SPACE_LAYOUT {
  if (node.agentId === 'writer' || node.riskLevel === 'alto') {
    return 'guards';
  }
  return node.provider === 'grok' ? 'grok' : 'openai';
}

export function buildIsoScene(
  nodes: PreviewNode[],
  edges: GraphEdge[],
  steps: RunStep[],
): IsoSceneModel {
  const stepByAgent = new Map(steps.map((s) => [s.agentId, s]));
  const buckets = new Map<string, IsoMappedNode[]>();
  const nodesById = new Map<string, IsoMappedNode>();

  for (const node of nodes) {
    const spaceKey = resolveSpaceKey(node);
    const list = buckets.get(spaceKey) ?? [];
    const step = stepByAgent.get(node.agentId);
    const mapped: IsoMappedNode = {
      node,
      step,
      effectiveStatus: step?.status ?? node.status,
      localX: 0,
      localY: list.length * 0.72,
    };
    list.push(mapped);
    buckets.set(spaceKey, list);
    nodesById.set(node.id, mapped);
    nodesById.set(node.agentId, mapped);
  }

  const spaces: IsoSpaceGroup[] = (Object.keys(SPACE_LAYOUT) as Array<keyof typeof SPACE_LAYOUT>)
    .map((key) => {
      const cfg = SPACE_LAYOUT[key];
      const items = buckets.get(key) ?? [];
      return {
        id: key,
        title: cfg.title,
        subtitle: cfg.subtitle,
        provider: cfg.provider,
        gridX: cfg.gridX,
        gridY: cfg.gridY,
        nodes: items,
      };
    })
    .filter((space) => space.nodes.length > 0);

  const mappedEdges: IsoMappedEdge[] = [];
  for (const edge of edges) {
    const from = nodesById.get(edge.sourceNodeId);
    const to = nodesById.get(edge.targetNodeId);
    if (!from || !to) continue;

    const effectiveStatus =
      to.step?.status === 'simulated_blocked' || edge.status === 'blocked'
        ? 'blocked'
        : to.step?.status === 'simulated_circuit_open' || from.step?.status === 'simulated_circuit_open'
          ? 'degraded'
          : edge.status;

    mappedEdges.push({ edge, from, to, effectiveStatus });
  }

  return { spaces, edges: mappedEdges, nodesById };
}
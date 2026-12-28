import type { GraphEdge, PreviewNode, ProviderName, RunStep } from '../types/orchestration';

export interface IsoSpaceGroup {
  id: string;
  title: string;
  subtitle: string;
  provider: ProviderName | 'guards';
  gridX: number;
  gridY: number;
  labelOffsetY: number;
  nodes: IsoMappedNode[];
}

export interface IsoMappedNode {
  node: PreviewNode;
  displayName: string;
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
  {
    title: string;
    subtitle: string;
    provider: ProviderName | 'guards';
    gridX: number;
    gridY: number;
    labelOffsetY: number;
  }
> = {
  openai: {
    title: 'Recepción y coordinación',
    subtitle: 'Entrada principal',
    provider: 'openai',
    gridX: -1.75,
    gridY: -1.05,
    labelOffsetY: -92,
  },
  grok: {
    title: 'Análisis y respaldo',
    subtitle: 'Contingencia automática',
    provider: 'grok',
    gridX: 1.85,
    gridY: -0.85,
    labelOffsetY: -92,
  },
  guards: {
    title: 'Control de riesgos',
    subtitle: 'Aprobación previa',
    provider: 'guards',
    gridX: 0,
    gridY: 1.4,
    labelOffsetY: 96,
  },
};

export function resolveSpaceKey(node: PreviewNode): keyof typeof SPACE_LAYOUT {
  if (node.agentId === 'writer' || node.riskLevel === 'alto') {
    return 'guards';
  }
  return node.provider === 'grok' ? 'grok' : 'openai';
}

export function getExecutiveNodeName(node: PreviewNode): string {
  switch (node.agentId) {
    case 'router':
      return 'Coordinador';
    case 'analyst':
      return 'Analista';
    case 'writer':
      return 'Ejecutor';
    default:
      return node.label;
  }
}

export function formatProviderLabel(provider: string): string {
  switch (provider) {
    case 'openai':
      return 'Motor principal';
    case 'grok':
      return 'Motor de respaldo';
    default:
      return 'Equipo interno';
  }
}

export function formatRiskLabel(riskLevel: string): string {
  switch (riskLevel) {
    case 'alto':
      return 'Requiere aprobación';
    case 'medio':
      return 'Revisión moderada';
    default:
      return 'Solo consulta';
  }
}

export function formatReasonLabel(reason?: string): string | null {
  if (!reason) return null;
  switch (reason) {
    case 'rate_limit_cooldown':
      return 'Se alcanzó el límite temporal de consultas.';
    case 'high_risk_confirmation_required':
      return 'Falta autorización para ejecutar acciones sensibles.';
    case 'provider_failover':
      return 'Se cambió automáticamente al motor de respaldo.';
    default:
      return 'El paso se detuvo o ajustó por una regla operativa.';
  }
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
      displayName: getExecutiveNodeName(node),
      step,
      effectiveStatus: step?.status ?? node.status,
      localX: 0,
      localY: list.length * 0.68,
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
        labelOffsetY: cfg.labelOffsetY,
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
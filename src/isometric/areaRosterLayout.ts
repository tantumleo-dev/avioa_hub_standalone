import type { DirectoryAgent, EnrichedAgentStep } from "../telemetry/agentSimulation";
import type { PreviewNode, RunStep } from "../types/orchestration";

export interface AreaRosterGroup {
  area: string;
  total: number;
  activeCount: number;
  backupCount: number;
  pausedCount: number;
  blockedCount: number;
  visibleAgents: DirectoryAgent[];
  overflowAgents: DirectoryAgent[];
  overflowCount: number;
}

export interface AreaRosterOptions {
  maxVisiblePerArea?: number;
  selectedArea?: string | null;
}

function normalizeStatus(status: DirectoryAgent["status"]): "active" | "backup" | "paused" | "blocked" {
  switch (status) {
    case "activo":
      return "active";
    case "respaldo":
      return "backup";
    case "pausa":
      return "paused";
    case "espera":
      return "blocked";
    default:
      return "active";
  }
}

export function buildAreaRosterGroups(
  directory: DirectoryAgent[],
  nodes: PreviewNode[],
  steps: RunStep[] | EnrichedAgentStep[],
  options: AreaRosterOptions = {}
): AreaRosterGroup[] {
  const maxVisiblePerArea = options.maxVisiblePerArea ?? 4;
  const activeAgentIds = new Set<string>([
    ...nodes.map((n) => n.agentId),
    ...steps.map((s) => s.agentId),
  ]);

  const byArea = new Map<string, DirectoryAgent[]>();
  for (const agent of directory) {
    const areaKey = agent.area || "General";
    const list = byArea.get(areaKey) ?? [];
    list.push(agent);
    byArea.set(areaKey, list);
  }

  const groups: AreaRosterGroup[] = [];

  for (const [area, agents] of byArea.entries()) {
    const sorted = [...agents].sort((a, b) => {
      const aActive = activeAgentIds.has(a.id) ? 0 : 1;
      const bActive = activeAgentIds.has(b.id) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return a.name.localeCompare(b.name, "es");
    });

    let activeCount = 0;
    let backupCount = 0;
    let pausedCount = 0;
    let blockedCount = 0;

    for (const agent of sorted) {
      const bucket = normalizeStatus(agent.status);
      if (bucket === "active") activeCount += 1;
      else if (bucket === "backup") backupCount += 1;
      else if (bucket === "paused") pausedCount += 1;
      else blockedCount += 1;
    }

    const limit = options.selectedArea === area ? sorted.length : maxVisiblePerArea;
    const visibleAgents = sorted.slice(0, limit);
    const overflowAgents = sorted.slice(limit);

    groups.push({
      area,
      total: sorted.length,
      activeCount,
      backupCount,
      pausedCount,
      blockedCount,
      visibleAgents,
      overflowAgents,
      overflowCount: overflowAgents.length,
    });
  }

  return groups.sort((a, b) => b.total - a.total || a.area.localeCompare(b.area, "es"));
}
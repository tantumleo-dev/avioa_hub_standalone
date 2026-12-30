# Especificación: Catálogo real de 59 agentes y claves compuestas

Este documento define la transición gradual desde la simulación actual (buildFiftyAgentDirectory, 50 agentes sintéticos) hacia el catálogo real de 59 agentes emitidos por el backend, sin romper AgentRosterDrawer, IsoSpacesView ni GraphView.

## 1. Contrato de identidad y clave compuesta

- id (ruteo/backend): identificador técnico original (router, analyst, writer o el ID del backend).
- spaceId (opcional en transición): identificador del espacio o célula de origen.
- rosterKey (UI/estado): clave compuesta para React key, selectedId y filtros (${spaceId}:${id}, o fallback ${area}:${id}).

## 2. Campos propuestos en DirectoryAgent

- id: string
- spaceId?: string
- rosterKey?: string
- name: string
- area: string
- provider?: "openai" | "grok" | "local"
- role?: string
- status: "activo" | "respaldo" | "pausa" | "espera"
- lastActivity: string
- tokensUsed: number
- isLiveStep: boolean
- isSimulated?: boolean
- reason?: string

## 3. Convivencia con la simulación actual

1. Mantener buildFiftyAgentDirectory como fallback estable (isSimulated: true).
2. Priorizar live.area cuando venga poblado y usar cell solo como respaldo.
3. Soportar lookup por rosterKey con fallback a agentId.
4. Evitar comparaciones literales sueltas (live.agentId === "router") cuando exista role.

## 4. Checklist previo a conectar API Keys reales

- [ ] Confirmar que el backend emite spaceId en nodos, aristas y steps.
- [ ] Validar campos exactos de fallback, retryAfterSeconds y tokens (tokensIn, tokensOut).
- [ ] Verificar en tema claro y oscuro que AgentRosterDrawer, IsoSpacesView y GraphView conserven la selección con rosterKey.
- [ ] Probar una corrida con incidencia (provider_error / fallback) para confirmar paridad entre ExecutiveResultCard y GraphView.

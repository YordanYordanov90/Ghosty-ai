type Graph = { nodes: unknown[]; edges: unknown[] };

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

// Ignore selection, measurement and other local React Flow state.
function graphContent(graph: Graph) {
  const nodes = graph.nodes.map(value => {
    const node = object(value), position = object(node.position), data = object(node.data), style = object(node.style);
    return [node.id, position.x, position.y, data.label, data.shape, data.color, data.textColor ?? null,
      style.width ?? null, style.height ?? null];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const edges = graph.edges.map(value => {
    const edge = object(value), data = object(edge.data);
    return [edge.id, edge.source, edge.target, edge.sourceHandle ?? null, edge.targetHandle ?? null, data.label ?? null];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify({ nodes, edges });
}

export function canvasFromStorage(storage: unknown): Graph | null {
  const flow = object(object(storage).flow);
  const nodes = flow.nodes, edges = flow.edges;
  if (!nodes || typeof nodes !== "object" || Array.isArray(nodes)
    || !edges || typeof edges !== "object" || Array.isArray(edges)) return null;
  return { nodes: Object.values(object(nodes)), edges: Object.values(object(edges)) };
}

export function sameCanvasContent(submitted: Graph, storage: unknown) {
  const shared = canvasFromStorage(storage);
  return shared !== null && graphContent(submitted) === graphContent(shared);
}

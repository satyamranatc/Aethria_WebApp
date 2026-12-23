const NODE_TYPES = ["archNode", "circleNode", "decisionNode", "queueNode", "dbNode", "rectNode", "noteNode", "cloudGroup"];
const TECHNOLOGIES = ["react", "nextjs", "nodejs", "python", "go", "postgres", "mongodb", "redis", "kafka", "docker", "kubernetes", "aws", "nginx", "graphql", "generic"];
const COLORS = ["indigo", "emerald", "amber", "rose", "cyan", "slate"];

const text = (value, max = 160) => String(value ?? "").trim().slice(0, max);

/** AI output to a diagram that always renders: string ids, known types, no dangling or duplicate edges. */
export function normalizeDiagram(raw) {
  const nodes = [];
  const ids = new Set();
  for (const [i, node] of (Array.isArray(raw?.nodes) ? raw.nodes : []).slice(0, 40).entries()) {
    if (!node || typeof node !== "object") continue;
    const id = text(node.id ?? `node-${i + 1}`, 60) || `node-${i + 1}`;
    if (ids.has(id)) continue;
    ids.add(id);
    const technology = text(node.technology, 20).toLowerCase();
    nodes.push({
      id,
      type: NODE_TYPES.includes(node.type) ? node.type : "archNode",
      step: Number.isFinite(Number(node.step)) && Number(node.step) > 0 ? Number(node.step) : nodes.length + 1,
      label: text(node.label, 60) || "Component",
      subtitle: text(node.subtitle),
      techBadge: text(node.techBadge, 40),
      technology: TECHNOLOGIES.includes(technology) ? technology : "generic",
      color: COLORS.includes(node.color) ? node.color : "indigo"
    });
  }

  const edges = [];
  const seen = new Set();
  for (const edge of Array.isArray(raw?.edges) ? raw.edges : []) {
    const source = text(edge?.source, 60);
    const target = text(edge?.target, 60);
    const key = `${source}->${target}`;
    if (source === target || !ids.has(source) || !ids.has(target) || seen.has(key)) continue;
    seen.add(key);
    edges.push({ id: `e-${source}-${target}`, source, target, label: text(edge.label, 60) });
  }

  return { title: text(raw?.title, 120) || "Architecture map", keyIdea: text(raw?.keyIdea, 300), nodes, edges };
}

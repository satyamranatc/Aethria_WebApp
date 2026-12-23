import dagre from 'dagre';
import { MarkerType } from '@xyflow/react';
import { NODE_SIZES } from '../components/canvas/CustomNodes';

const sizeOf = (type) => NODE_SIZES[type] || NODE_SIZES.archNode;

export const makeNode = ({ id, type = 'archNode', position = { x: 0, y: 0 }, ...data }) => ({
  id,
  type,
  position,
  ...sizeOf(type),
  zIndex: type === 'cloudGroup' ? -1 : 0,
  data
});

export const makeEdge = ({ id, source, target, label = '', sourceHandle = 'b', targetHandle = 't' }) => ({
  id: id || `e-${source}-${target}`,
  source,
  target,
  sourceHandle,
  targetHandle,
  label,
  type: 'smoothstep',
  markerEnd: { type: MarkerType.ArrowClosed, color: '#6f7682' },
  style: { stroke: '#9aa1ac', strokeWidth: 1.5 },
  labelStyle: { fontSize: 11, fontWeight: 600, fill: '#545b67' },
  labelBgPadding: [5, 2],
  labelBgBorderRadius: 4,
  labelBgStyle: { fill: '#f7f8f9' }
});

/** Places connected nodes in ranks. direction: 'TB' or 'LR' */
export function layoutMap(nodes, edges, direction = 'TB') {
  const horizontal = direction === 'LR';
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: direction, nodesep: 48, ranksep: horizontal ? 110 : 72 });

  // Boundaries are drawn around things by hand, so they keep their place
  const placed = nodes.filter((n) => n.type !== 'cloudGroup');
  placed.forEach((n) => graph.setNode(n.id, { ...sizeOf(n.type) }));
  edges.forEach((e) => {
    if (graph.hasNode(e.source) && graph.hasNode(e.target)) {
      graph.setEdge(e.source, e.target, { width: (e.label || '').length * 6.5, height: 18, labelpos: 'c' });
    }
  });
  dagre.layout(graph);

  return {
    nodes: nodes.map((n) => {
      if (n.type === 'cloudGroup') return n;
      const { x, y } = graph.node(n.id);
      const { width, height } = sizeOf(n.type);
      return { ...n, position: { x: Math.round(x - width / 2), y: Math.round(y - height / 2) } };
    }),
    edges: edges.map((e) => ({ ...e, sourceHandle: horizontal ? 'r' : 'b', targetHandle: horizontal ? 'l' : 't' }))
  };
}

/** API diagram to React Flow elements */
export const fromDiagram = (diagram, direction) =>
  layoutMap(
    diagram.nodes.map((n) => makeNode(n)),
    diagram.edges.map((e) => makeEdge(e)),
    direction
  );

/** React Flow elements to the API diagram format */
export const toDiagram = ({ title, keyIdea, nodes, edges }) => ({
  title,
  keyIdea,
  nodes: nodes.map((n) => ({ id: n.id, type: n.type, ...n.data })),
  edges: edges.map(({ source, target, label }) => ({ source, target, label }))
});

/** GitHub and GitLab render this directly in a README */
export function toMermaid({ nodes, edges }, direction = 'TB') {
  const ids = new Map(nodes.map((n, i) => [n.id, `n${i + 1}`]));
  const clean = (text) => String(text || '').replace(/"/g, '#quot;').replace(/\s+/g, ' ');
  const shapes = { dbNode: ['[("', '")]'], circleNode: ['(("', '"))'], decisionNode: ['{"', '"}'], queueNode: ['>"', '"]'] };
  return [
    `flowchart ${direction}`,
    ...nodes.map((n) => {
      const [open, close] = shapes[n.type] || ['["', '"]'];
      return `  ${ids.get(n.id)}${open}${clean(n.data.label)}${close}`;
    }),
    ...edges.map((e) => `  ${ids.get(e.source)} -->${e.label ? `|"${clean(e.label)}"|` : ''} ${ids.get(e.target)}`)
  ].join('\n');
}

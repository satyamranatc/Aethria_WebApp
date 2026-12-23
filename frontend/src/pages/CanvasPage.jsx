import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Background,
  ConnectionMode,
  Controls,
  ReactFlow,
  addEdge,
  getNodesBounds,
  getViewportForBounds,
  useEdgesState,
  useNodesState
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { toPng } from 'html-to-image';
import { ArrowUp, Download, FileCode2, FolderGit2, Loader2, MoveHorizontal, MoveVertical, Plus, Trash2, Undo2, X } from 'lucide-react';
import SEOHead from '../components/common/SEOHead';
import { NODE_COLORS, NODE_SIZES, nodeTypes } from '../components/canvas/CustomNodes';
import FormattedMessage from '../components/chat/FormattedMessage';
import { Button, Field, IconButton, Notice, Tabs, inputClass, useToast } from '../components/ui';
import { sendChatRequest } from '../services/chatService';
import { generateDiagram } from '../services/diagramService';
import { fetchProjectArchitectureGraph, fetchUserProjects } from '../services/projectService';
import { fromDiagram, layoutMap, makeEdge, makeNode, toDiagram, toMermaid } from '../utils/canvasLayout';
import { errorText } from '../utils/format';

const PALETTE = [
  { type: 'archNode', label: 'Service', name: 'New service', technology: 'nodejs' },
  { type: 'circleNode', label: 'Client or user', name: 'Client' },
  { type: 'dbNode', label: 'Database', name: 'Database', technology: 'postgres', color: 'emerald' },
  { type: 'queueNode', label: 'Queue', name: 'Queue', technology: 'kafka', color: 'amber' },
  { type: 'decisionNode', label: 'Decision', name: 'Condition?' },
  { type: 'rectNode', label: 'Box', name: 'Component' },
  { type: 'cloudGroup', label: 'Boundary', name: 'Network boundary' },
  { type: 'noteNode', label: 'Note', name: 'Note' }
];
const TECHNOLOGIES = ['generic', 'react', 'nextjs', 'nodejs', 'python', 'go', 'postgres', 'mongodb', 'redis', 'kafka', 'docker', 'kubernetes', 'aws', 'nginx', 'graphql'];
const EXAMPLES = ['Checkout service with Stripe webhooks and idempotency', 'Read-through cache in front of Postgres', 'Image upload pipeline with a worker queue'];

const storageKey = (projectId) => `aethria_map:${projectId || 'draft'}`;
const EMPTY = { title: '', keyIdea: '', direction: 'TB', nodes: [], edges: [] };

function readMap(projectId) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(projectId)));
    if (Array.isArray(saved?.nodes) && Array.isArray(saved?.edges)) return { ...EMPTY, ...saved };
  } catch {
    // A damaged draft is treated as no draft
  }
  return EMPTY;
}

export default function CanvasPage({ isAuthenticated }) {
  const [params] = useSearchParams();
  const projectId = params.get('project') || '';
  return <MapEditor key={projectId} projectId={projectId} isAuthenticated={isAuthenticated} />;
}

function MapEditor({ projectId, isAuthenticated }) {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [initial] = useState(() => readMap(projectId));
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [meta, setMeta] = useState({ title: initial.title, keyIdea: initial.keyIdea, direction: initial.direction });
  const [projects, setProjects] = useState([]);
  const [history, setHistory] = useState([]);

  const [mode, setMode] = useState('edit');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [answer, setAnswer] = useState('');
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  const flowRef = useRef(null);
  const startedRef = useRef(false);
  const selectedNode = nodes.find((n) => n.selected);
  const selectedEdge = !selectedNode && edges.find((e) => e.selected);
  const isEmpty = nodes.length === 0;

  useEffect(() => {
    if (isAuthenticated) fetchUserProjects().then(setProjects).catch(() => {});
  }, [isAuthenticated]);

  // Keeps the map across refreshes
  useEffect(() => {
    const timer = setTimeout(() => {
      const strip = (items) => items.map(({ selected: _s, dragging: _d, measured: _m, ...rest }) => rest);
      try {
        localStorage.setItem(storageKey(projectId), JSON.stringify({ ...meta, nodes: strip(nodes), edges: strip(edges) }));
      } catch {
        // Storage is full or blocked: the map still works for this visit
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [projectId, meta, nodes, edges]);

  const fit = useCallback(() => setTimeout(() => flowRef.current?.fitView({ padding: 0.15, maxZoom: 1, duration: 250 }), 60), []);
  const remember = () => setHistory((past) => [...past.slice(-19), { meta, nodes, edges }]);

  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(history.slice(0, -1));
    setMeta(last.meta);
    setNodes(last.nodes);
    setEdges(last.edges);
  };

  const show = (diagram) => {
    remember();
    const laidOut = fromDiagram(diagram, meta.direction);
    setNodes(laidOut.nodes);
    setEdges(laidOut.edges);
    setMeta((prev) => ({ ...prev, title: diagram.title, keyIdea: diagram.keyIdea }));
    fit();
  };

  const run = async (label, action) => {
    setBusy(label);
    setError('');
    setAnswer('');
    try {
      await action();
      return true;
    } catch (err) {
      setError(errorText(err, 'The map could not be drawn. Please try again.'));
      return false;
    } finally {
      setBusy('');
    }
  };

  const mapProject = () => run('Reading the project files', async () => show(await fetchProjectArchitectureGraph(projectId)));
  const draw = (text, current = null) => run(current ? 'Updating the map' : 'Drawing the map', async () => show(await generateDiagram(text, current)));

  const ask = (text) =>
    run('Thinking', async () => {
      const map = toDiagram({ ...meta, nodes, edges });
      const reply = await sendChatRequest({
        temperature: 0.3,
        messages: [
          {
            role: 'user',
            content: `You are a principal software architect. Answer in under 200 words, only about this architecture map.\n\n${JSON.stringify(map)}\n\nQuestion: ${text}`
          }
        ]
      });
      setAnswer(reply?.message?.content || 'No answer came back.');
    });

  // Opened from a project with no saved map, or from a chat message
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const fromChat = location.state?.prompt;
    if (fromChat) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
      draw(fromChat);
    } else if (projectId && initial.nodes.length === 0) mapProject();
    // Runs once per map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (event) => {
    event?.preventDefault();
    const text = prompt.trim();
    if (!text || busy) return;
    const ok = mode === 'ask' && !isEmpty ? await ask(text) : await draw(text, isEmpty ? null : toDiagram({ ...meta, nodes, edges }));
    if (ok) setPrompt('');
  };

  const onConnect = useCallback((connection) => setEdges((list) => addEdge(makeEdge({ ...connection, id: `e-${crypto.randomUUID()}` }), list)), [setEdges]);

  const addNode = ({ type, name, technology = 'generic', color = 'indigo' }) => {
    remember();
    const size = NODE_SIZES[type];
    const box = document.querySelector('.react-flow')?.getBoundingClientRect();
    const center = flowRef.current?.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 }) || { x: 0, y: 0 };
    const offset = (nodes.length % 6) * 24;
    const position = { x: Math.round(center.x - size.width / 2 + offset), y: Math.round(center.y - size.height / 2 + offset) };
    const node = makeNode({ id: `n-${crypto.randomUUID()}`, type, position, label: name, subtitle: '', techBadge: '', technology, color });
    setNodes((list) => [...list.map((n) => ({ ...n, selected: false })), { ...node, selected: true }]);
    setEdges((list) => list.map((e) => ({ ...e, selected: false })));
    setIsPaletteOpen(false);
  };

  const updateNode = (key, value) => setNodes((list) => list.map((n) => (n.id === selectedNode.id ? { ...n, data: { ...n.data, [key]: value } } : n)));
  const changeType = (type) => setNodes((list) => list.map((n) => (n.id === selectedNode.id ? { ...n, type, ...NODE_SIZES[type], zIndex: type === 'cloudGroup' ? -1 : 0 } : n)));
  const updateEdge = (label) => setEdges((list) => list.map((e) => (e.id === selectedEdge.id ? { ...e, label } : e)));

  const removeSelected = () => {
    remember();
    if (selectedNode) {
      setNodes((list) => list.filter((n) => n.id !== selectedNode.id));
      setEdges((list) => list.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
    } else setEdges((list) => list.filter((e) => e.id !== selectedEdge.id));
  };

  const arrange = (direction) => {
    remember();
    const laidOut = layoutMap(nodes, edges, direction);
    setNodes(laidOut.nodes);
    setEdges(laidOut.edges);
    setMeta((prev) => ({ ...prev, direction }));
    fit();
  };

  const clear = () => {
    remember();
    setNodes([]);
    setEdges([]);
    setMeta((prev) => ({ ...prev, title: '', keyIdea: '' }));
    toast('Map cleared. Undo brings it back.');
  };

  const exportPng = async () => {
    const bounds = getNodesBounds(nodes);
    const pad = 48;
    const width = Math.ceil(bounds.width + pad * 2);
    const height = Math.ceil(bounds.height + pad * 2);
    const viewport = getViewportForBounds(bounds, width, height, 1, 1, 0);
    try {
      const url = await toPng(document.querySelector('.react-flow__viewport'), {
        backgroundColor: '#ffffff',
        width,
        height,
        pixelRatio: 2,
        style: { width: `${width}px`, height: `${height}px`, transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})` }
      });
      const link = document.createElement('a');
      link.download = `${(meta.title || 'architecture-map').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      link.href = url;
      link.click();
    } catch {
      toast('Could not export the image.', 'danger');
    }
  };

  const copyMermaid = async () => {
    await navigator.clipboard.writeText(toMermaid({ nodes, edges }, meta.direction));
    toast('Copied as Mermaid. It renders in a GitHub README.');
  };

  return (
    <div className="flex h-full flex-col">
      <SEOHead title="Architecture maps | Aethria" description="Architecture maps drawn from your code or a description." canonicalUrl="https://www.aethria.in/canvas" />

      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-white px-3 py-2 sm:px-4">
        <input
          value={meta.title}
          onChange={(e) => setMeta((prev) => ({ ...prev, title: e.target.value }))}
          placeholder="Untitled map"
          aria-label="Map title"
          className="h-8 min-w-0 flex-1 basis-40 rounded-md bg-transparent px-2 text-sm font-bold text-ink outline-none placeholder:text-faint hover:bg-subtle focus:bg-subtle"
        />
        {projects.length > 0 && (
          <select
            aria-label="Map source"
            value={projectId}
            onChange={(e) => navigate(e.target.value ? `/canvas?project=${e.target.value}` : '/canvas')}
            className="h-8 max-w-44 rounded-md border border-line bg-white px-2 text-xs font-medium text-ink"
          >
            <option value="">Blank map</option>
            {projects.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {projectId && (
          <Button icon={FolderGit2} disabled={Boolean(busy)} onClick={mapProject}>
            {isEmpty ? 'Map the code' : 'Redraw from code'}
          </Button>
        )}
        <div className="flex items-center">
          <IconButton icon={Undo2} label="Undo" disabled={history.length === 0} onClick={undo} />
          <IconButton icon={MoveVertical} label="Arrange top to bottom" disabled={isEmpty} onClick={() => arrange('TB')} />
          <IconButton icon={MoveHorizontal} label="Arrange left to right" disabled={isEmpty} onClick={() => arrange('LR')} />
          <IconButton icon={FileCode2} label="Copy as Mermaid" disabled={isEmpty} onClick={copyMermaid} />
          <IconButton icon={Download} label="Export PNG" disabled={isEmpty} onClick={exportPng} />
          <IconButton icon={Trash2} label="Clear map" disabled={isEmpty} onClick={clear} />
        </div>
      </header>

      <div className="relative min-h-0 flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeDragStart={remember}
          onBeforeDelete={async () => {
            remember();
            return true;
          }}
          onInit={(instance) => {
            flowRef.current = instance;
          }}
          connectionMode={ConnectionMode.Loose}
          deleteKeyCode={['Backspace', 'Delete']}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          minZoom={0.15}
        >
          <Background gap={20} size={1} color="#d5d9df" />
          {!isEmpty && <Controls showInteractive={false} position="top-right" />}
        </ReactFlow>

        <div className="absolute left-3 top-3 z-10">
          <Button icon={isPaletteOpen ? X : Plus} aria-expanded={isPaletteOpen} onClick={() => setIsPaletteOpen((v) => !v)}>
            Add
          </Button>
          {isPaletteOpen && (
            <ul className="mt-1.5 w-40 rounded-lg border border-line bg-white p-1 shadow-md">
              {PALETTE.map((item) => (
                <li key={item.type}>
                  <button type="button" onClick={() => addNode(item)} className="w-full rounded px-2.5 py-1.5 text-left text-xs font-medium text-ink hover:bg-subtle">
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {isEmpty && !busy && (
          <div className="pointer-events-none absolute inset-x-0 top-[18%] z-[5] flex justify-center px-6">
            <div className="pointer-events-auto max-w-md text-center">
              <h1 className="text-xl font-bold tracking-tight text-ink">Map a system</h1>
              <p className="mt-1.5 text-sm text-muted">
                {projects.length > 0 ? 'Pick a project above to draw its architecture from the real code, or describe a system below.' : 'Describe a system below and edit the result by hand or in words.'}
              </p>
              <ul className="mt-5 space-y-1.5">
                {EXAMPLES.map((example) => (
                  <li key={example}>
                    <button type="button" onClick={() => setPrompt(example)} className="w-full rounded-md border border-line bg-white px-3 py-2 text-xs text-ink hover:border-faint">
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {(selectedNode || selectedEdge) && (
          <aside aria-label="Selected item" className="absolute inset-x-3 bottom-28 z-10 max-h-[46%] overflow-y-auto rounded-lg border border-line bg-white p-4 shadow-md sm:inset-x-auto sm:bottom-auto sm:right-14 sm:top-3 sm:max-h-[calc(100%-9rem)] sm:w-64">
            {selectedNode ? (
              <div key={selectedNode.id} className="space-y-3">
                <Field label="Name">
                  <input value={selectedNode.data.label} onChange={(e) => updateNode('label', e.target.value)} className={inputClass} />
                </Field>
                <Field label="Description">
                  <textarea rows={2} value={selectedNode.data.subtitle} onChange={(e) => updateNode('subtitle', e.target.value)} className={inputClass} />
                </Field>
                <Field label="Type">
                  <select value={selectedNode.type} onChange={(e) => changeType(e.target.value)} className={inputClass}>
                    {PALETTE.map((item) => (
                      <option key={item.type} value={item.type}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </Field>
                {['archNode', 'dbNode', 'queueNode'].includes(selectedNode.type) && (
                  <>
                    <Field label="Technology">
                      <input value={selectedNode.data.techBadge} onChange={(e) => updateNode('techBadge', e.target.value)} placeholder="Redis 7" className={inputClass} />
                    </Field>
                    {selectedNode.type === 'archNode' && (
                      <Field label="Icon">
                        <select value={selectedNode.data.technology} onChange={(e) => updateNode('technology', e.target.value)} className={inputClass}>
                          {TECHNOLOGIES.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </select>
                      </Field>
                    )}
                    <div className="flex gap-2" role="group" aria-label="Colour">
                      {Object.entries(NODE_COLORS).map(([name, value]) => (
                        <button
                          key={name}
                          type="button"
                          aria-label={name}
                          aria-pressed={selectedNode.data.color === name}
                          onClick={() => updateNode('color', name)}
                          className={`h-5 w-5 rounded-full ${selectedNode.data.color === name ? 'ring-2 ring-ink ring-offset-2' : ''}`}
                          style={{ backgroundColor: value }}
                        />
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <Field label="Connection label">
                <input key={selectedEdge.id} value={selectedEdge.label || ''} onChange={(e) => updateEdge(e.target.value)} placeholder="POST /orders" className={inputClass} />
              </Field>
            )}
            <Button variant="danger" icon={Trash2} onClick={removeSelected} className="mt-4 w-full">
              Delete
            </Button>
          </aside>
        )}

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center p-3">
          <div className="pointer-events-auto w-full max-w-2xl space-y-2">
            {error && (
              <Notice tone="danger" onDismiss={() => setError('')}>
                {error}
              </Notice>
            )}
            {answer && (
              <div className="relative max-h-64 overflow-y-auto rounded-lg border border-line bg-white px-4 py-2 pr-10 shadow-md">
                <IconButton icon={X} label="Close answer" onClick={() => setAnswer('')} className="absolute right-1.5 top-1.5" />
                <FormattedMessage content={answer} isAssistant />
              </div>
            )}
            {busy ? (
              <div role="status" className="flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-3 text-xs font-medium text-muted shadow-md">
                <Loader2 className="h-4 w-4 animate-spin" />
                {busy}
              </div>
            ) : (
              <form onSubmit={submit} className="rounded-lg border border-line bg-white p-2 shadow-md focus-within:border-accent">
                {!isEmpty && meta.keyIdea && <p className="px-2 pb-1.5 text-2xs text-muted">{meta.keyIdea}</p>}
                <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  {!isEmpty && (
                    <Tabs
                      label="Prompt mode"
                      value={mode}
                      onChange={setMode}
                      options={[
                        { id: 'edit', label: 'Change' },
                        { id: 'ask', label: 'Ask' }
                      ]}
                    />
                  )}
                  <input
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={isEmpty ? 'Describe the system to map' : mode === 'ask' ? 'Where is the single point of failure?' : 'Add a Redis cache in front of the database'}
                    aria-label="Prompt"
                    className="h-8 min-w-0 flex-1 bg-transparent px-2 text-sm outline-none placeholder:text-faint"
                  />
                  <button type="submit" aria-label="Send" disabled={!prompt.trim()} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-strong disabled:opacity-40">
                    <ArrowUp className="h-4 w-4" />
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

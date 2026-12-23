import React, { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import { Box, Cloud, Container, Database, GitBranch, Globe, Radio, Server, Shield, Terminal, User, Workflow, Zap } from 'lucide-react';

const TECH_ICONS = {
  react: Globe,
  nextjs: Globe,
  nodejs: Server,
  python: Terminal,
  go: Zap,
  postgres: Database,
  mongodb: Database,
  redis: Zap,
  kafka: Radio,
  docker: Container,
  kubernetes: Box,
  aws: Cloud,
  nginx: Shield,
  graphql: Workflow,
  generic: Box
};

export const NODE_COLORS = {
  indigo: '#4f46e5',
  emerald: '#0f7a4d',
  amber: '#b45309',
  rose: '#be123c',
  cyan: '#0e7490',
  slate: '#475569'
};

// The layout engine uses these exact sizes, so lines meet the boxes and nothing overlaps
export const NODE_SIZES = {
  archNode: { width: 232, height: 92 },
  dbNode: { width: 232, height: 92 },
  queueNode: { width: 232, height: 92 },
  rectNode: { width: 232, height: 92 },
  noteNode: { width: 232, height: 92 },
  circleNode: { width: 116, height: 116 },
  decisionNode: { width: 168, height: 168 },
  cloudGroup: { width: 420, height: 280 }
};

const HANDLE = '!h-2 !w-2 !border !border-white !bg-faint';

function Handles() {
  return (
    <>
      <Handle id="t" type="target" position={Position.Top} className={HANDLE} />
      <Handle id="l" type="target" position={Position.Left} className={HANDLE} />
      <Handle id="b" type="source" position={Position.Bottom} className={HANDLE} />
      <Handle id="r" type="source" position={Position.Right} className={HANDLE} />
    </>
  );
}

const ring = (selected) => (selected ? 'border-accent ring-2 ring-accent/25' : 'border-line');

function CardNode({ data, selected, type }) {
  const Icon = type === 'dbNode' ? Database : type === 'queueNode' ? Radio : TECH_ICONS[data.technology] || Box;
  const color = NODE_COLORS[data.color] || NODE_COLORS.indigo;
  const shape = { dbNode: 'rounded-[18px]', queueNode: 'rounded-lg border-dashed' }[type] || 'rounded-lg';

  return (
    <div title={data.subtitle} className={`flex h-full w-full flex-col overflow-hidden border bg-white px-3 py-2.5 ${shape} ${ring(selected)}`}>
      <Handles />
      <div className="flex items-center gap-1.5">
        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color }} aria-hidden="true" />
        <h4 className="truncate text-xs font-bold text-ink">{data.label}</h4>
        {data.step > 0 && <span className="ml-auto shrink-0 font-mono text-2xs text-faint">{data.step}</span>}
      </div>
      {data.subtitle && <p className="mt-1 line-clamp-2 break-words text-2xs leading-[1.35] text-muted">{data.subtitle}</p>}
      {data.techBadge && <p className="mt-auto truncate pt-0.5 text-[11px] font-semibold leading-none" style={{ color }}>{data.techBadge}</p>}
    </div>
  );
}

function RectNode({ data, selected }) {
  return (
    <div title={data.subtitle} className={`flex h-full w-full flex-col overflow-hidden rounded-md border bg-subtle px-3 py-2.5 ${ring(selected)}`}>
      <Handles />
      <h4 className="truncate text-xs font-bold text-ink">{data.label}</h4>
      {data.subtitle && <p className="mt-1 line-clamp-3 text-2xs leading-[1.35] text-muted">{data.subtitle}</p>}
    </div>
  );
}

function CircleNode({ data, selected }) {
  return (
    <div title={data.subtitle} className={`flex h-full w-full flex-col items-center justify-center rounded-full border bg-white p-3 text-center ${ring(selected)}`}>
      <Handles />
      <User className="mb-1 h-4 w-4 text-muted" aria-hidden="true" />
      <span className="line-clamp-2 break-words text-2xs font-bold leading-tight text-ink">{data.label}</span>
    </div>
  );
}

function DecisionNode({ data, selected }) {
  return (
    <div title={data.subtitle} className="relative flex h-full w-full items-center justify-center">
      <div className={`absolute inset-[25px] rotate-45 rounded-md border bg-warn-soft ${selected ? 'border-accent ring-2 ring-accent/25' : 'border-[#e5c48d]'}`} />
      <Handles />
      <div className="relative w-[104px] text-center">
        <GitBranch className="mx-auto mb-1 h-3.5 w-3.5 text-warn" aria-hidden="true" />
        <h4 className="line-clamp-3 break-words text-2xs font-bold leading-tight text-ink">{data.label}</h4>
      </div>
    </div>
  );
}

function CloudGroupNode({ data, selected }) {
  return (
    <div className={`h-full w-full rounded-xl border border-dashed p-3 ${selected ? 'border-accent bg-accent/5' : 'border-faint bg-ink/[0.02]'}`}>
      <div className="flex items-center gap-1.5 text-xs font-bold text-muted">
        <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
        {data.label}
      </div>
    </div>
  );
}

function NoteNode({ data, selected }) {
  return (
    <div className={`h-full w-full overflow-hidden rounded-md border bg-warn-soft px-3 py-2.5 ${selected ? 'border-accent ring-2 ring-accent/25' : 'border-[#e5c48d]'}`}>
      <Handles />
      <p className="text-2xs font-bold text-warn">{data.label}</p>
      {data.subtitle && <p className="mt-1 line-clamp-3 text-2xs leading-[1.35] text-ink">{data.subtitle}</p>}
    </div>
  );
}

const Card = memo(CardNode);

export const nodeTypes = {
  archNode: Card,
  dbNode: Card,
  queueNode: Card,
  decisionNode: memo(DecisionNode),
  circleNode: memo(CircleNode),
  rectNode: memo(RectNode),
  cloudGroup: memo(CloudGroupNode),
  noteNode: memo(NoteNode)
};

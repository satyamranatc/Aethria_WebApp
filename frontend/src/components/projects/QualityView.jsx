import React, { useState } from 'react';
import { Check, ListPlus, RotateCcw, ScanSearch, WandSparkles } from 'lucide-react';
import { Badge, Button, EmptyState, Notice, Tabs } from '../ui';
import { scoreTone, timeAgo } from '../../utils/format';

const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const SEVERITY_TONE = { critical: 'danger', high: 'danger', medium: 'warn', low: 'neutral' };
const BAR = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger' };
const DIMENSIONS = ['security', 'quality', 'architecture', 'performance', 'testing', 'documentation'];

export default function QualityView({ project, issues, onRun, isRunning, onOpen, onFix, fixingId, onSetStatus, onAddTask }) {
  const [show, setShow] = useState('open');
  const [severity, setSeverity] = useState('all');
  const audit = project.audit;
  const score = project.healthScore || {};

  if (!audit?.scannedAt) {
    return (
      <EmptyState
        icon={ScanSearch}
        title={isRunning ? 'Checking your code' : 'This project has not been checked'}
        action={
          <Button variant="primary" icon={ScanSearch} loading={isRunning} onClick={onRun}>
            Run quality check
          </Button>
        }
      >
        Fixed rules run on every source file, then the AI reviews the files most likely to carry risk. Every point lost traces back to a finding you can open.
      </EmptyState>
    );
  }

  const open = issues.filter((i) => i.status !== 'resolved');
  const resolved = issues.filter((i) => i.status === 'resolved');
  const visible = (show === 'open' ? open : resolved)
    .filter((i) => severity === 'all' || i.severity === severity)
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.path.localeCompare(b.path) || a.line - b.line);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-3xl font-bold tabular-nums tracking-tight text-ink">
              {score.overall}
              <span className="text-base font-medium text-faint"> / 100</span>
            </p>
            <p className="mt-1 text-xs text-muted">
              {audit.filesChecked} of {audit.filesTotal} files checked by rules, {audit.filesReadByAi || 0} read by AI. Last run {timeAgo(audit.scannedAt)}.
            </p>
            {/* The server caps the total so an average cannot hide a serious finding */}
            {score.overall === 79 && <p className="mt-1 text-xs text-muted">Held at 79 while a high severity finding is open.</p>}
            {score.overall === 49 && <p className="mt-1 text-xs text-muted">Held at 49 while a critical finding is open.</p>}
          </div>
          <Button icon={ScanSearch} loading={isRunning} onClick={onRun}>
            Run again
          </Button>
        </div>

        {audit.aiError && <Notice>The AI review did not finish, so these results come from the fixed rules only. {audit.aiError}</Notice>}

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-4 sm:grid-cols-3">
          {DIMENSIONS.filter((d) => typeof score[d] === 'number').map((dimension) => (
            <div key={dimension}>
              <div className="flex items-baseline justify-between text-xs">
                <dt className="capitalize text-muted">{dimension}</dt>
                <dd className="font-semibold tabular-nums text-ink">{score[dimension]}</dd>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-line">
                <div className={`h-full ${BAR[scoreTone(score[dimension])]}`} style={{ width: `${score[dimension]}%` }} />
              </div>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-center gap-3">
          <Tabs
            label="Findings"
            value={show}
            onChange={setShow}
            options={[
              { id: 'open', label: 'Open', count: open.length },
              { id: 'resolved', label: 'Resolved', count: resolved.length }
            ]}
          />
          <select
            aria-label="Severity"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
            className="h-8 rounded-md border border-line bg-white px-2 text-xs font-medium text-ink"
          >
            <option value="all">All severities</option>
            {SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)} ({(show === 'open' ? open : resolved).filter((i) => i.severity === s).length})
              </option>
            ))}
          </select>
        </div>

        {visible.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted">{show === 'open' ? 'No open findings here.' : 'Nothing resolved yet.'}</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line bg-white">
            {visible.map((issue) => (
              <li key={issue._id} className="p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={SEVERITY_TONE[issue.severity]}>{issue.severity}</Badge>
                  <h3 className="text-sm font-semibold text-ink">{issue.title}</h3>
                  <span className="text-2xs text-faint">{issue.source === 'rule' ? 'Rule' : 'AI review'}</span>
                </div>
                <button type="button" onClick={() => onOpen(issue)} className="mt-1 break-all text-left font-mono text-2xs font-medium text-accent hover:underline">
                  {issue.path}:{issue.line}
                </button>
                {issue.description && <p className="mt-1.5 text-xs leading-relaxed text-muted">{issue.description}</p>}
                {issue.suggestedFix && <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-ink">{issue.suggestedFix}</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {issue.status === 'resolved' ? (
                    <Button icon={RotateCcw} onClick={() => onSetStatus(issue, 'open')}>
                      Reopen
                    </Button>
                  ) : (
                    <>
                      <Button icon={WandSparkles} loading={fixingId === issue._id} disabled={Boolean(fixingId)} onClick={() => onFix(issue)}>
                        Propose a fix
                      </Button>
                      <Button icon={ListPlus} variant="ghost" onClick={() => onAddTask(issue)}>
                        Add to tasks
                      </Button>
                      <Button icon={Check} variant="ghost" onClick={() => onSetStatus(issue, 'resolved')}>
                        Mark resolved
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {project.recommendations?.length > 0 && (
          <section>
            <h2 className="text-sm font-bold text-ink">Wider recommendations</h2>
            <ul className="mt-2 space-y-3">
              {project.recommendations.map((rec, i) => (
                <li key={rec.id || i} className="text-xs leading-relaxed">
                  <p className="font-semibold text-ink">{rec.title}</p>
                  <p className="text-muted">{rec.description}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

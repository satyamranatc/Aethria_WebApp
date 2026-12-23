import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FolderGit2, Plus, RefreshCw, Search } from 'lucide-react';
import SEOHead from '../components/common/SEOHead';
import CreateProjectModal from '../components/projects/CreateProjectModal';
import { Badge, Button, EmptyState, IconButton, Notice, inputClass } from '../components/ui';
import { fetchUserProjects } from '../services/projectService';
import { errorText, isLinked, scoreTone, timeAgo } from '../utils/format';

const COLUMNS = 'md:grid md:grid-cols-[minmax(0,1fr)_92px_92px_92px_150px] md:items-center md:gap-4';

export default function ProjectCommandCenterPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('updated');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      setProjects(await fetchUserProjects({ sort }));
    } catch (err) {
      setError(errorText(err, 'Could not load your projects.'));
    }
  }, [sort]);

  useEffect(() => {
    load();
  }, [load]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const visible = (projects || []).filter((p) => words.every((w) => `${p.name} ${p.description} ${p.framework}`.toLowerCase().includes(w)));
  const toReview = (projects || []).reduce((sum, p) => sum + (p.pendingChangeCount || 0), 0);

  return (
    <div className="h-full overflow-y-auto">
      <SEOHead title="Projects | Aethria" description="Codebases connected from VS Code." canonicalUrl="https://www.aethria.in/projects" />
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-ink">Projects</h1>
            {projects?.length > 0 && (
              <p className="mt-1 text-sm text-muted">{toReview ? `${toReview} ${toReview === 1 ? 'change needs' : 'changes need'} your review.` : 'Nothing is waiting for your review.'}</p>
            )}
          </div>
          <Button variant="primary" icon={Plus} onClick={() => setIsCreateOpen(true)}>
            New project
          </Button>
        </div>

        {error && (
          <div className="mt-6">
            <Notice tone="danger">{error}</Notice>
          </div>
        )}

        {projects?.length > 0 && (
          <div className="mt-6 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-faint" aria-hidden="true" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter projects" aria-label="Filter projects" className={`${inputClass} h-9 pl-9`} />
            </div>
            <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)} className="h-9 rounded-md border border-line bg-white px-2 text-xs font-medium">
              <option value="updated">Recent</option>
              <option value="name">Name</option>
              <option value="health">Quality</option>
            </select>
            <IconButton icon={RefreshCw} label="Refresh" onClick={load} className="!h-9 !w-9" />
          </div>
        )}

        {projects === null && !error && (
          <div role="status" aria-label="Loading projects" className="mt-6 space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-lg bg-subtle" />
            ))}
          </div>
        )}

        {projects?.length === 0 && (
          <div className="mt-8 rounded-lg border border-line bg-white">
            <EmptyState icon={FolderGit2} title="Connect your first codebase">
              <ol className="mt-2 space-y-1.5 text-left">
                <li>1. Install the Aethria extension in VS Code.</li>
                <li>
                  2. Copy your token from{' '}
                  <Link to="/profile" className="font-semibold text-accent hover:underline">
                    Account
                  </Link>{' '}
                  and paste it into the extension.
                </li>
                <li>3. Open a folder and choose Sync. It appears here.</li>
              </ol>
            </EmptyState>
          </div>
        )}

        {projects?.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-lg border border-line bg-white">
            <div className={`hidden border-b border-line px-4 py-2 text-2xs font-semibold text-faint ${COLUMNS}`}>
              <span>Project</span>
              <span>To review</span>
              <span>Findings</span>
              <span>Quality</span>
              <span>VS Code</span>
            </div>
            <ul className="divide-y divide-line">
              {visible.map((p) => {
                const score = p.audit?.scannedAt ? p.healthScore?.overall : null;
                return (
                  <li key={p._id}>
                    <Link to={`/projects/${p._id}`} className={`block px-4 py-3 hover:bg-subtle ${COLUMNS}`}>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{p.name}</p>
                        <p className="truncate text-xs text-muted">
                          {[p.framework, `${p.totalFiles ?? p.stats?.totalFiles ?? 0} files`, p.stats?.totalLinesOfCode > 0 && `${p.stats.totalLinesOfCode.toLocaleString()} lines`].filter(Boolean).join(', ')}
                        </p>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-muted md:contents">
                        <span>
                          {p.pendingChangeCount ? <Badge tone="warn">{p.pendingChangeCount}</Badge> : <span className="text-faint">0</span>}
                          <span className="md:hidden"> to review</span>
                        </span>
                        <span>
                          {p.audit?.scannedAt ? p.openIssueCount : <span className="text-faint">Not checked</span>}
                          {p.audit?.scannedAt && <span className="md:hidden"> findings</span>}
                        </span>
                        <span className={score == null ? 'hidden md:inline' : ''}>{score == null ? <span className="text-faint">-</span> : <Badge tone={scoreTone(score)}>{score}</Badge>}</span>
                        <span className={isLinked(p) ? '' : 'text-faint'}>{isLinked(p) ? `Synced ${timeAgo(p.workspaceLinkedAt || p.lastSyncedAt)}` : 'Not connected'}</span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {visible.length === 0 && <p className="px-4 py-10 text-center text-xs text-muted">No project matches "{query}".</p>}
          </div>
        )}
      </div>
      {isCreateOpen && <CreateProjectModal onClose={() => setIsCreateOpen(false)} onCreated={(project) => navigate(`/projects/${project._id}`)} />}
    </div>
  );
}

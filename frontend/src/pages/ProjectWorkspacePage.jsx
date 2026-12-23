import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { FileCode2, Files, Loader2, Lock, MessageSquare, Save, Settings2, Trash2, Workflow, X } from 'lucide-react';
import SEOHead from '../components/common/SEOHead';
import FileTree from '../components/projects/FileTree';
import CodeEditor from '../components/projects/CodeEditor';
import ChangesView from '../components/projects/ChangesView';
import QualityView from '../components/projects/QualityView';
import KanbanBoard from '../components/projects/KanbanBoard';
import AssistantPanel from '../components/projects/AssistantPanel';
import { Button, EmptyState, Field, IconButton, Modal, Tabs, inputClass, useToast } from '../components/ui';
import { errorText, isLinked, timeAgo } from '../utils/format';
import {
  approveProjectChange,
  chatWithProjectAi,
  createProjectFile,
  createProjectTask,
  deleteProject,
  deleteProjectFile,
  deleteProjectTask,
  fetchProjectChanges,
  fetchProjectDetails,
  fetchProjectFileContent,
  fetchProjectFileTree,
  generateProjectTasksFromAi,
  proposeAiCodePlan,
  proposeCodeChange,
  rejectProjectChange,
  renameProjectFile,
  resolveProjectIssue,
  runComprehensiveCodeReview,
  updateProjectDetails,
  updateProjectFileContent,
  updateProjectTask
} from '../services/projectService';

const VIEWS = ['code', 'changes', 'quality', 'tasks'];
const isWide = () => window.matchMedia('(min-width: 1024px)').matches;
const isOpenChange = (change) => change.status === 'pending' || change.status === 'approved';
const signature = (changes) => changes.filter(isOpenChange).map((c) => `${c._id}${c.status}${c.updatedAt}`).sort().join();

export default function ProjectWorkspacePage({ projectId }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.includes(params.get('view')) ? params.get('view') : 'code';

  const [project, setProject] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [files, setFiles] = useState([]);
  const [changes, setChanges] = useState([]);
  const [issues, setIssues] = useState([]);
  const [tasks, setTasks] = useState([]);

  // One buffer per open file, so switching tabs never mixes or loses code
  const [tabs, setTabs] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [buffers, setBuffers] = useState({});
  const [focusLine, setFocusLine] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  const [selectedChangeId, setSelectedChangeId] = useState(null);
  const [busyChangeId, setBusyChangeId] = useState(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const [fixingId, setFixingId] = useState(null);
  const [isGeneratingTasks, setIsGeneratingTasks] = useState(false);

  const [messages, setMessages] = useState([]);
  const [isAssistantBusy, setIsAssistantBusy] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(isWide);
  const [isTreeOpen, setIsTreeOpen] = useState(isWide);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const buffersRef = useRef(buffers);
  const changesRef = useRef(changes);
  useEffect(() => {
    buffersRef.current = buffers;
    changesRef.current = changes;
  });

  const setView = useCallback((next) => setParams(next === 'code' ? {} : { view: next }, { replace: true }), [setParams]);
  const fail = useCallback((error, fallback) => toast(errorText(error, fallback), 'danger'), [toast]);

  const activeFile = files.find((f) => f._id === activeId) || null;
  const activeBuffer = buffers[activeId];
  const isDirty = (id) => buffers[id]?.draft !== undefined && buffers[id].draft !== buffers[id].saved;
  const hasUnsaved = tabs.some(isDirty);
  const isReadOnly = activeFile?.isBinary || activeFile?.isSensitive;

  const refresh = useCallback(async () => {
    const [details, tree, changeList] = await Promise.all([fetchProjectDetails(projectId), fetchProjectFileTree(projectId), fetchProjectChanges(projectId)]);
    setProject(details.project);
    setIssues(details.issues || []);
    setTasks(details.tasks || []);
    setFiles(tree);
    setChanges(changeList);

    const known = new Set(tree.map((f) => f._id));
    setTabs((open) => open.filter((id) => known.has(id)));
    setActiveId((id) => (known.has(id) ? id : null));

    // Pick up newer code for open files, but never replace unsaved edits
    const reloadable = Object.entries(buffersRef.current).filter(([id, b]) => known.has(id) && b.draft === b.saved);
    const fresh = await Promise.all(reloadable.map(([id]) => fetchProjectFileContent(projectId, id).catch(() => null)));
    setBuffers((prev) => {
      const next = { ...prev };
      for (const file of fresh) {
        const current = file && prev[file._id];
        if (current && current.draft === current.saved) next[file._id] = { saved: file.content || '', draft: file.content || '' };
      }
      return next;
    });
    return tree;
  }, [projectId]);

  const openFile = useCallback(
    async (file, line = null) => {
      setView('code');
      setTabs((open) => (open.includes(file._id) ? open : [...open, file._id]));
      setActiveId(file._id);
      setFocusLine(line ? { line } : null);
      if (!isWide()) setIsTreeOpen(false);
      if (buffersRef.current[file._id] || file.isBinary) return;
      try {
        const full = await fetchProjectFileContent(projectId, file._id);
        setBuffers((prev) => (prev[file._id] ? prev : { ...prev, [file._id]: { saved: full?.content || '', draft: full?.content || '' } }));
        // Scroll only after the code is there
        if (line) setFocusLine({ line });
      } catch (error) {
        setTabs((open) => open.filter((id) => id !== file._id));
        setActiveId((id) => (id === file._id ? null : id));
        fail(error, `Could not open ${file.path}.`);
      }
    },
    [projectId, setView, fail]
  );

  const openPath = (path, line) => {
    const file = files.find((f) => f.path === path);
    if (file) openFile(file, line);
    else toast(`${path} is no longer in this project.`, 'danger');
  };

  useEffect(() => {
    let active = true;
    refresh()
      .then((tree) => {
        const first = tree.find((f) => /^readme\.md$/i.test(f.path)) || tree.find((f) => !f.isBinary && !f.isSensitive);
        if (active && first && params.get('view') === null && isWide()) openFile(first);
      })
      .catch((error) => active && setLoadError(errorText(error, 'Could not load this project.')));
    return () => {
      active = false;
    };
    // Runs once per project
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Notice when VS Code writes an approved change, or queues a new one
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const latest = await fetchProjectChanges(projectId, 'pending,approved');
        if (signature(latest) !== signature(changesRef.current)) await refresh();
      } catch {
        // Offline for a moment: the next tick tries again
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [projectId, refresh]);

  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsaved]);

  const save = async () => {
    if (!activeFile || !isDirty(activeId) || isSaving || isReadOnly) return;
    const id = activeId;
    const content = buffers[id].draft;
    setIsSaving(true);
    try {
      await updateProjectFileContent(projectId, id, content);
      setBuffers((prev) => ({ ...prev, [id]: { ...prev[id], saved: content } }));
      setChanges(await fetchProjectChanges(projectId));
      toast('Saved. Approve it under Changes to write it to disk.');
    } catch (error) {
      fail(error, 'Could not save the file.');
    } finally {
      setIsSaving(false);
    }
  };

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const closeTab = (id) => {
    if (isDirty(id) && !window.confirm('Close this file and lose the unsaved edits?')) return;
    const index = tabs.indexOf(id);
    const rest = tabs.filter((t) => t !== id);
    setTabs(rest);
    setBuffers(({ [id]: _closed, ...others }) => others);
    if (id === activeId) {
      setActiveId(rest[Math.min(index, rest.length - 1)] || null);
      setFocusLine(null);
    }
  };

  const createFile = async (filePath) => {
    try {
      const created = await createProjectFile(projectId, { filePath, content: '' });
      await refresh();
      openFile(created);
      return true;
    } catch (error) {
      fail(error, 'Could not create the file.');
      return false;
    }
  };

  const renameFile = async (file) => {
    const next = window.prompt('New path', file.path)?.trim();
    if (!next || next === file.path) return;
    try {
      await renameProjectFile(projectId, file._id, next);
      await refresh();
    } catch (error) {
      fail(error, 'Could not rename the file.');
    }
  };

  const removeFile = async (file) => {
    if (!window.confirm(`Delete ${file.path} from the cloud copy? It stays on your disk until you approve the change.`)) return;
    try {
      await deleteProjectFile(projectId, file._id);
      await refresh();
    } catch (error) {
      fail(error, 'Could not delete the file.');
    }
  };

  const showChange = (id) => {
    setSelectedChangeId(id);
    setView('changes');
    if (!isWide()) setIsAssistantOpen(false);
  };

  const approve = async (list) => {
    try {
      for (const change of list) {
        setBusyChangeId(change._id);
        await approveProjectChange(projectId, change._id);
      }
      toast(list.length > 1 ? `Approved ${list.length} changes.` : `Approved ${list[0].path}.`);
    } catch (error) {
      fail(error, 'Could not approve the change.');
    } finally {
      setBusyChangeId(null);
      await refresh().catch(() => {});
    }
  };

  const reject = async (change) => {
    setBusyChangeId(change._id);
    try {
      await rejectProjectChange(projectId, change._id);
    } catch (error) {
      fail(error, 'Could not reject the change.');
    } finally {
      setBusyChangeId(null);
      await refresh().catch(() => {});
    }
  };

  const addMessage = (message) => setMessages((prev) => [...prev, { id: `${Date.now()}-${prev.length}`, ...message }]);

  const ask = async (question) => {
    const history = messages.filter((m) => !m.isError).map(({ role, content }) => ({ role, content }));
    addMessage({ role: 'user', content: question });
    setIsAssistantBusy(true);
    try {
      const reply = await chatWithProjectAi(projectId, {
        message: question,
        activeFilePath: isReadOnly ? '' : activeFile?.path,
        activeFileContent: isReadOnly ? undefined : activeBuffer?.draft,
        history
      });
      addMessage({ role: 'assistant', content: reply.message, sources: reply.sources });
    } catch (error) {
      addMessage({ role: 'assistant', content: errorText(error, 'The assistant could not answer.'), isError: true });
    } finally {
      setIsAssistantBusy(false);
    }
  };

  const edit = async (prompt, targetFilePath) => {
    addMessage({ role: 'user', content: prompt });
    setIsAssistantBusy(true);
    try {
      const plan = await proposeAiCodePlan(projectId, { prompt, targetFilePath });
      const steps = plan.planSteps.map((s, i) => `${i + 1}. ${s}`).join('\n');
      addMessage({
        role: 'assistant',
        content: [`**${plan.planTitle}**`, plan.summary, steps].filter(Boolean).join('\n\n'),
        changes: plan.changes.filter(Boolean),
        skipped: plan.skipped
      });
      setChanges(await fetchProjectChanges(projectId));
    } catch (error) {
      addMessage({ role: 'assistant', content: errorText(error, 'Could not plan this change.'), isError: true });
    } finally {
      setIsAssistantBusy(false);
    }
  };

  const applyCode = async (code, path) => {
    const target = path || activeFile?.path;
    if (!target) return toast('Open the file this code belongs to first.', 'danger');
    try {
      const change = await proposeCodeChange(projectId, { path: target, proposedContent: code, description: 'Code from the assistant' });
      setChanges(await fetchProjectChanges(projectId));
      showChange(change._id);
    } catch (error) {
      fail(error, 'Could not turn this code into a change.');
    }
  };

  const runReview = async () => {
    setIsReviewing(true);
    try {
      const result = await runComprehensiveCodeReview(projectId);
      setIssues(result.issues);
      setProject((prev) => ({ ...prev, healthScore: result.healthScore, audit: result.audit, recommendations: result.recommendations }));
    } catch (error) {
      fail(error, 'The quality check failed.');
    } finally {
      setIsReviewing(false);
    }
  };

  const fixIssue = async (issue) => {
    setFixingId(issue._id);
    try {
      const plan = await proposeAiCodePlan(projectId, {
        prompt: `Fix this finding in ${issue.path} near line ${issue.line}: ${issue.title}. ${issue.description} ${issue.suggestedFix}`,
        targetFilePath: issue.path
      });
      setChanges(await fetchProjectChanges(projectId));
      showChange(plan.changes.find(Boolean)?._id);
    } catch (error) {
      fail(error, 'Could not propose a fix.');
    } finally {
      setFixingId(null);
    }
  };

  const setIssueStatus = async (issue, status) => {
    try {
      const updated = await resolveProjectIssue(projectId, issue._id, status);
      setIssues((prev) => prev.map((i) => (i._id === issue._id ? updated : i)));
    } catch (error) {
      fail(error, 'Could not update the finding.');
    }
  };

  const createTask = async (data) => {
    try {
      const task = await createProjectTask(projectId, data);
      setTasks((prev) => [task, ...prev]);
      return true;
    } catch (error) {
      fail(error, 'Could not add the task.');
      return false;
    }
  };

  const updateTask = async (id, updates) => {
    const before = tasks;
    setTasks((prev) => prev.map((t) => (t._id === id ? { ...t, ...updates } : t)));
    try {
      await updateProjectTask(projectId, id, updates);
    } catch (error) {
      setTasks(before);
      fail(error, 'Could not update the task.');
    }
  };

  const removeTask = async (id) => {
    try {
      await deleteProjectTask(projectId, id);
      setTasks((prev) => prev.filter((t) => t._id !== id));
    } catch (error) {
      fail(error, 'Could not delete the task.');
    }
  };

  const generateTasks = async (prompt) => {
    setIsGeneratingTasks(true);
    try {
      const created = await generateProjectTasksFromAi(projectId, prompt);
      setTasks((prev) => [...created, ...prev]);
      return true;
    } catch (error) {
      fail(error, 'Could not create tasks.');
      return false;
    } finally {
      setIsGeneratingTasks(false);
    }
  };

  const changeTypes = useMemo(() => Object.fromEntries(changes.filter(isOpenChange).map((c) => [c.path, c.type])), [changes]);
  const dirtyPaths = new Set(files.filter((f) => isDirty(f._id)).map((f) => f.path));

  if (loadError) {
    return (
      <EmptyState title="Could not open this project" action={<Button onClick={() => navigate('/projects')}>Back to projects</Button>}>
        {loadError}
      </EmptyState>
    );
  }
  if (!project) {
    return (
      <div className="flex h-full items-center justify-center text-muted" role="status" aria-label="Loading project">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <SEOHead title={`${project.name} | Aethria`} description="Project workspace" canonicalUrl={`https://www.aethria.in/projects/${projectId}`} />

      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-white px-3 py-2 sm:px-4">
        <div className="min-w-0 flex-1 basis-40">
          <div className="flex items-center gap-1.5 text-sm">
            <Link to="/projects" className="hidden text-muted hover:text-ink sm:inline">
              Projects
            </Link>
            <span className="hidden text-faint sm:inline">/</span>
            <h1 className="truncate font-bold text-ink">{project.name}</h1>
          </div>
          <p className="truncate text-2xs text-faint">
            {isLinked(project) ? `Synced from VS Code ${timeAgo(project.workspaceLinkedAt || project.lastSyncedAt)}` : 'Not connected to VS Code'}
          </p>
        </div>
        <div className="order-last w-full overflow-x-auto no-scrollbar md:order-none md:w-auto">
          <Tabs
            label="Project views"
            value={view}
            onChange={setView}
            options={[
              { id: 'code', label: 'Code' },
              { id: 'changes', label: 'Changes', count: changes.filter(isOpenChange).length },
              { id: 'quality', label: 'Quality', count: project.audit?.scannedAt ? issues.filter((i) => i.status !== 'resolved').length : 0 },
              { id: 'tasks', label: 'Tasks', count: tasks.filter((t) => t.status !== 'done').length }
            ]}
          />
        </div>
        <div className="flex items-center">
          <IconButton icon={Workflow} label="Map this codebase" onClick={() => navigate(`/canvas?project=${projectId}`)} />
          <IconButton icon={Settings2} label="Project settings" onClick={() => setIsSettingsOpen(true)} />
          <IconButton icon={MessageSquare} label="Assistant" active={isAssistantOpen} onClick={() => setIsAssistantOpen((v) => !v)} />
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {view === 'code' && isTreeOpen && (
          <aside className="absolute inset-y-0 left-0 z-20 w-64 border-r border-line bg-white shadow-lg lg:static lg:w-60 lg:shrink-0 lg:shadow-none">
            <FileTree
              files={files}
              activePath={activeFile?.path}
              changeTypes={changeTypes}
              dirtyPaths={dirtyPaths}
              onOpen={openFile}
              onCreate={createFile}
              onRename={renameFile}
              onDelete={removeFile}
            />
          </aside>
        )}

        <main className="flex min-w-0 flex-1 flex-col">
          {view === 'code' && (
            <>
              <div className="flex items-center border-b border-line bg-white pr-2">
                <IconButton icon={Files} label="Files" active={isTreeOpen} onClick={() => setIsTreeOpen((v) => !v)} className="mx-1" />
                <div role="tablist" aria-label="Open files" className="no-scrollbar flex min-w-0 flex-1 overflow-x-auto">
                  {tabs.map((id) => {
                    const file = files.find((f) => f._id === id);
                    if (!file) return null;
                    return (
                      <div key={id} className={`group flex shrink-0 items-center border-b-2 ${id === activeId ? 'border-accent text-ink' : 'border-transparent text-muted'}`}>
                        <button type="button" role="tab" aria-selected={id === activeId} title={file.path} onClick={() => openFile(file)} className="h-9 pl-3 text-xs font-medium">
                          {file.name}
                        </button>
                        <button type="button" aria-label={`Close ${file.name}`} onClick={() => closeTab(id)} className="mx-1 flex h-5 w-5 items-center justify-center rounded hover:bg-subtle">
                          {isDirty(id) ? <span className="h-2 w-2 rounded-full bg-accent group-hover:hidden" /> : null}
                          <X className={`h-3 w-3 ${isDirty(id) ? 'hidden group-hover:block' : ''}`} />
                        </button>
                      </div>
                    );
                  })}
                </div>
                {activeFile && changeTypes[activeFile.path] && (
                  <Button variant="ghost" onClick={() => showChange(changes.find((c) => isOpenChange(c) && c.path === activeFile.path)._id)} className="hidden sm:inline-flex">
                    Review change
                  </Button>
                )}
                {activeFile && !isReadOnly && (
                  <Button icon={Save} loading={isSaving} disabled={!isDirty(activeId)} onClick={save} title="Save (⌘S)">
                    Save
                  </Button>
                )}
              </div>
              {!activeFile ? (
                <EmptyState icon={FileCode2} title={files.length ? 'No file open' : 'This project has no files'}>
                  {files.length ? 'Pick a file from the tree.' : 'Open the folder in VS Code and sync it with the Aethria extension, or create a file here.'}
                </EmptyState>
              ) : activeFile.isBinary ? (
                <EmptyState title="Binary file">This file cannot be shown as text.</EmptyState>
              ) : !activeBuffer ? (
                <div className="flex flex-1 items-center justify-center text-muted" role="status" aria-label="Loading file">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : (
                <>
                  {activeFile.isSensitive && (
                    <p className="flex items-center gap-1.5 border-b border-line bg-warn-soft px-4 py-1.5 text-2xs font-medium text-warn">
                      <Lock className="h-3 w-3" />
                      Protected file. Values never leave your machine, and the AI cannot read or edit it.
                    </p>
                  )}
                  <CodeEditor
                    value={activeBuffer.draft}
                    onChange={(draft) => setBuffers((prev) => ({ ...prev, [activeId]: { ...prev[activeId], draft } }))}
                    path={activeFile.path}
                    readOnly={isReadOnly}
                    focusLine={focusLine}
                  />
                </>
              )}
            </>
          )}

          {view === 'changes' && (
            <ChangesView
              project={project}
              changes={changes}
              selectedId={selectedChangeId}
              onSelect={setSelectedChangeId}
              onApprove={approve}
              onReject={reject}
              busyId={busyChangeId}
            />
          )}
          {view === 'quality' && (
            <QualityView
              project={project}
              issues={issues}
              onRun={runReview}
              isRunning={isReviewing}
              onOpen={(issue) => openPath(issue.path, issue.line)}
              onFix={fixIssue}
              fixingId={fixingId}
              onSetStatus={setIssueStatus}
              onAddTask={async (issue) => {
                const ok = await createTask({
                  title: issue.title,
                  description: `${issue.path}:${issue.line}\n${issue.description}`,
                  priority: issue.severity === 'critical' ? 'urgent' : issue.severity,
                  relatedFiles: [issue.path]
                });
                if (ok) toast('Added to tasks.');
              }}
            />
          )}
          {view === 'tasks' && (
            <KanbanBoard
              tasks={tasks}
              onCreateTask={createTask}
              onUpdateTask={updateTask}
              onDeleteTask={removeTask}
              onGenerateTasksAi={generateTasks}
              isGeneratingAi={isGeneratingTasks}
            />
          )}
        </main>

        {isAssistantOpen && (
          <aside aria-label="Assistant" className="absolute inset-0 z-30 border-l border-line bg-white sm:left-auto sm:w-96 lg:static lg:w-[360px] lg:shrink-0">
            <AssistantPanel
              messages={messages}
              isBusy={isAssistantBusy}
              activePath={activeFile?.path}
              onAsk={ask}
              onEdit={edit}
              onOpenSource={(s) => {
                openPath(s.path, s.start);
                if (!isWide()) setIsAssistantOpen(false);
              }}
              onOpenChange={showChange}
              onApplyCode={applyCode}
              onClose={() => setIsAssistantOpen(false)}
            />
          </aside>
        )}
      </div>

      {isSettingsOpen && (
        <ProjectSettings
          project={project}
          onClose={() => setIsSettingsOpen(false)}
          onSaved={(updated) => {
            setProject((prev) => ({ ...prev, ...updated }));
            setIsSettingsOpen(false);
          }}
          onDeleted={() => navigate('/projects')}
        />
      )}
    </div>
  );
}

function ProjectSettings({ project, onClose, onSaved, onDeleted }) {
  const toast = useToast();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || '');
  const [isBusy, setIsBusy] = useState(false);

  const run = async (action, fallback) => {
    setIsBusy(true);
    try {
      await action();
    } catch (error) {
      toast(errorText(error, fallback), 'danger');
      setIsBusy(false);
    }
  };

  return (
    <Modal
      title="Project settings"
      onClose={onClose}
      footer={
        <>
          <Button
            variant="danger"
            icon={Trash2}
            disabled={isBusy}
            className="mr-auto"
            onClick={() =>
              window.confirm(`Delete "${project.name}" from Aethria? Its cloud files, changes and tasks are removed for good. Files on your disk are not touched.`) &&
              run(async () => {
                await deleteProject(project._id);
                onDeleted();
              }, 'Could not delete the project.')
            }
          >
            Delete project
          </Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={isBusy}
            disabled={!name.trim()}
            onClick={() =>
              run(async () => {
                const updated = await updateProjectDetails(project._id, { name: name.trim(), description: description.trim() });
                onSaved({ name: updated.name, description: updated.description });
              }, 'Could not save the settings.')
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Description">
          <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
        </Field>
        <dl className="space-y-1 text-xs text-muted">
          <div className="flex gap-2">
            <dt className="w-20 shrink-0">Folder</dt>
            <dd className="break-all font-mono text-ink">{project.workspacePath || 'Not connected'}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-20 shrink-0">Branch</dt>
            <dd className="font-mono text-ink">{project.gitBranch}</dd>
          </div>
        </dl>
      </div>
    </Modal>
  );
}

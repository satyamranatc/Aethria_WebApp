import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Bookmark, Check, Code2, Copy, Download, FilePlus2, FolderGit2, Loader2, Mic, Monitor, Save, Smartphone, Square, Tablet, Undo2, Volume2, VolumeX } from 'lucide-react';
import SEOHead from '../components/common/SEOHead';
import CreateProjectModal from '../components/projects/CreateProjectModal';
import BuildsModal from '../components/studio/BuildsModal';
import PhoneModal from '../components/studio/PhoneModal';
import PushModal from '../components/studio/PushModal';
import { Button, EmptyState, Field, IconButton, Modal, Notice, Tabs, inputClass, useToast } from '../components/ui';
import { useStudioRemote } from '../hooks/useStudioRemote';
import { useStudioVoice } from '../hooks/useStudioVoice';
import { generateCanvasUpdate } from '../services/builderGroqService';
import { fetchUserProjects } from '../services/projectService';
import { STUDIO_VOICES } from '../services/studioSpeechService';
import { fetchVoiceStudioSessionById, saveVoiceStudioSession } from '../services/voiceStudioService';
import { buildCanvasDocument } from '../utils/canvasDocument';
import { errorText } from '../utils/format';
import { highlightCode } from '../utils/syntaxHighlighter';

const DEFAULT_ROOM = 'AETH-STUDIO';
const ROOM_KEY = 'aethria_studio_room';
const EXAMPLES = ['A navbar with a logo, three links and a sign in button', 'A pricing section with three plans', 'A contact form with name, email and message'];
const VIEWPORTS = [
  { id: 'desktop', label: 'Desktop width', icon: Monitor, className: 'w-full' },
  { id: 'tablet', label: 'Tablet width', icon: Tablet, className: 'w-[768px]' },
  { id: 'mobile', label: 'Phone width', icon: Smartphone, className: 'w-[390px] max-w-full' }
];
const EMPTY_BUILD = { id: null, title: '', canvasHtml: '', chat: [] };

export default function VoiceStudioPage({ user, isAuthenticated, onOpenAuth }) {
  if (!isAuthenticated) {
    return (
      <div className="flex h-full items-center justify-center">
        <SEOHead title="Voice Studio | Aethria" description="Build web pages by voice and send them to your codebase." canonicalUrl="https://www.aethria.in/builder" />
        <EmptyState
          icon={Mic}
          title="Sign in to build by voice"
          action={
            <Button variant="primary" onClick={() => onOpenAuth()}>
              Sign in
            </Button>
          }
        >
          Describe a page out loud, watch it appear, then send it to your project as a change you can review.
        </EmptyState>
      </div>
    );
  }
  return <Studio key={user.id} user={user} />;
}

function readDraft(key) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key));
    if (typeof draft?.canvasHtml === 'string' && Array.isArray(draft.chat)) return { ...EMPTY_BUILD, ...draft };
  } catch {
    // A damaged draft is treated as no draft
  }
  return EMPTY_BUILD;
}

function Studio({ user }) {
  const toast = useToast();
  const draftKey = `aethria_studio_draft:${user.id}`;

  const [build, setBuild] = useState(() => readDraft(draftKey));
  const [past, setPast] = useState([]);
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState(build.projectId || '');
  const [viewport, setViewport] = useState('desktop');
  const [voiceId, setVoiceId] = useState(STUDIO_VOICES[0].id);
  const [isSpeechOn, setIsSpeechOn] = useState(true);
  const [isThinking, setIsThinking] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [isCodeOpen, setIsCodeOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mobileView, setMobileView] = useState('chat');
  const [modal, setModal] = useState(null); // project | builds | phone | push | save
  const [roomCode, setRoomCode] = useState(() => localStorage.getItem(ROOM_KEY) || DEFAULT_ROOM);

  const { canvasHtml, chat } = build;
  const project = projects?.find((p) => p._id === projectId) || null;
  const endRef = useRef(null);
  const thinkingRef = useRef(false);
  // Changes when the canvas is replaced, so an answer that arrives late is dropped
  const runRef = useRef(0);

  useEffect(() => {
    fetchUserProjects()
      .then((list) => {
        setProjects(list);
        setProjectId((id) => (list.some((p) => p._id === id) ? id : list[0]?._id || ''));
      })
      .catch((err) => {
        setProjects([]);
        setError(errorText(err, 'Could not load your projects.'));
      });
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ ...build, projectId }));
    } catch {
      // Storage is full or blocked: saving to the account still works
    }
  }, [draftKey, build, projectId]);

  const voice = useStudioVoice({ onCommand: (command) => runCommand(command), voiceId, isSpeechOn });

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [chat, isThinking, voice.interim]);

  const previewDoc = useMemo(() => buildCanvasDocument(canvasHtml, { isPreview: true }), [canvasHtml]);
  const highlighted = useMemo(() => (isCodeOpen ? highlightCode(canvasHtml, 'html') : ''), [isCodeOpen, canvasHtml]);

  const requireCanvas = () => {
    if (canvasHtml) return true;
    setError('The canvas is empty. Describe something to build first.');
    return false;
  };

  const download = () => {
    if (!requireCanvas()) return;
    const url = URL.createObjectURL(new Blob([buildCanvasDocument(canvasHtml)], { type: 'text/html;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(build.title || 'voice-build').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.html`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const openPush = () => {
    if (!requireCanvas()) return;
    voice.stop();
    setModal('push');
  };
  const openSave = () => {
    if (!canvasHtml && chat.length === 0) return requireCanvas();
    voice.stop();
    setModal('save');
  };

  const runCommand = async (command) => {
    const request = command.trim();
    if (!request) return;
    if (thinkingRef.current) {
      remote.emit('studio:chat_message', { role: 'assistant', content: 'Still working on the last request.', timestamp: Date.now() });
      return;
    }
    setError('');
    if (/\b(send|push|sync)\b.*\bvs ?code\b/i.test(request)) return openPush();
    if (/\bdownload\b.*\b(this|it|code|page|html)\b/i.test(request)) return download();
    if (!project) {
      voice.stop();
      setError('Choose a project first.');
      return;
    }

    const history = [...chat, { role: 'user', content: request }];
    const run = ++runRef.current;
    thinkingRef.current = true;
    setIsThinking(true);
    voice.stopSpeech();
    setBuild((prev) => ({ ...prev, chat: history }));
    try {
      const { speech, html } = await generateCanvasUpdate(history, canvasHtml);
      if (run !== runRef.current) return;
      if (html !== canvasHtml) setPast((list) => [...list.slice(-19), canvasHtml]);
      setBuild((prev) => ({ ...prev, canvasHtml: html, chat: [...history, { role: 'assistant', content: speech }] }));
      setMobileView('canvas');
      thinkingRef.current = false;
      setIsThinking(false);
      voice.speak(speech);
    } catch (err) {
      if (run !== runRef.current) return;
      // Put the request back, so it can be sent again without retyping it
      setBuild((prev) => ({ ...prev, chat }));
      setText(request);
      setError(err.message);
      voice.stop();
    } finally {
      if (run === runRef.current) {
        thinkingRef.current = false;
        setIsThinking(false);
      }
    }
  };

  const replaceBuild = (next) => {
    runRef.current += 1;
    thinkingRef.current = false;
    setIsThinking(false);
    voice.stop();
    setError('');
    setBuild(next);
  };

  const undo = () => {
    if (past.length === 0) return;
    setBuild((prev) => ({ ...prev, canvasHtml: past.at(-1) }));
    setPast((list) => list.slice(0, -1));
  };
  const startNew = () => {
    if ((canvasHtml || chat.length > 0) && !window.confirm('Start a new canvas? Anything you have not saved is lost.')) return;
    setPast([]);
    replaceBuild(EMPTY_BUILD);
  };
  const clearFromPhone = () => {
    setPast((list) => (canvasHtml ? [...list.slice(-19), canvasHtml] : list));
    replaceBuild({ ...EMPTY_BUILD, id: build.id, title: build.title });
  };

  const openBuild = async (id) => {
    const saved = await fetchVoiceStudioSessionById(id);
    setPast([]);
    replaceBuild({ id: saved.id, title: saved.title, canvasHtml: saved.canvasHtml, chat: saved.chatHistory.map(({ role, content }) => ({ role, content })) });
    if (projects?.some((p) => p._id === saved.projectId)) setProjectId(saved.projectId);
    if (STUDIO_VOICES.some((v) => v.id === saved.selectedVoice)) setVoiceId(saved.selectedVoice);
    setViewport(saved.viewport);
    setMobileView('canvas');
    setModal(null);
  };

  const save = async (title) => {
    const saved = await saveVoiceStudioSession({ id: build.id, title, projectId: projectId || null, canvasHtml, chatHistory: chat, selectedVoice: voiceId, viewport });
    setBuild((prev) => ({ ...prev, id: saved.id, title: saved.title }));
    setModal(null);
    toast(`Saved "${saved.title}".`);
  };

  const selectProject = (id) => {
    setProjectId(id);
    const next = projects.find((p) => p._id === id);
    if (next) remote.emit('studio:select_project', { projectId: id, projectName: next.name, framework: next.framework });
  };
  const addProject = useCallback((created) => {
    setProjects((list) => [created, ...(list || []).filter((p) => p._id !== created._id)]);
    setProjectId(created._id);
  }, []);

  const phoneActions = {
    set_viewport: (value) => VIEWPORTS.some((v) => v.id === value) && setViewport(value),
    save_build: openSave,
    clear_canvas: clearFromPhone,
    push_vscode: openPush,
    toggle_code: () => setIsCodeOpen((v) => !v),
    undo
  };
  const lastMessage = chat.at(-1);
  const remote = useStudioRemote({
    enabled: true,
    roomCode,
    handlers: {
      onCommand: runCommand,
      onAction: (action, payload) => phoneActions[action]?.(payload),
      onSelectProject: (id) => projects?.some((p) => p._id === id) && setProjectId(id),
      onProjectCreated: addProject
    },
    state: {
      status: isThinking ? 'thinking' : voice.status,
      hasCanvas: Boolean(canvasHtml),
      viewport,
      title: build.title || 'Untitled build',
      turnsCount: chat.length,
      lastSpoken: lastMessage?.role === 'assistant' ? lastMessage.content : null,
      activeProjectId: project?._id || null,
      activeProjectName: project?.name || null,
      activeProjectFramework: project?.framework || null,
      activeProjectWorkspace: project?.workspacePath || null,
      activeProjectFilesCount: project?.totalFiles || 0
    }
  });

  const changeRoom = (code) => {
    localStorage.setItem(ROOM_KEY, code);
    setRoomCode(code);
  };

  const copyCode = async () => {
    await navigator.clipboard.writeText(buildCanvasDocument(canvasHtml));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isListening = voice.status === 'listening';
  const isSpeaking = voice.status === 'speaking';

  return (
    <div className="flex h-full flex-col">
      <SEOHead title="Voice Studio | Aethria" description="Build web pages by voice and send them to your codebase." canonicalUrl="https://www.aethria.in/builder" />

      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-white px-3 py-2 sm:px-4">
        <h1 className="min-w-0 flex-1 basis-32 truncate text-sm font-bold text-ink">{build.title || 'Untitled build'}</h1>
        {projects?.length > 0 && (
          <select
            aria-label="Project"
            value={projectId}
            onChange={(e) => (e.target.value === 'new' ? setModal('project') : selectProject(e.target.value))}
            className="h-8 max-w-44 rounded-md border border-line bg-white px-2 text-xs font-medium text-ink"
          >
            {projects.map((p) => (
              <option key={p._id} value={p._id}>
                {p.name}
              </option>
            ))}
            <option value="new">New project...</option>
          </select>
        )}
        <div className="flex items-center">
          <IconButton icon={FilePlus2} label="New canvas" onClick={startNew} />
          <IconButton icon={Bookmark} label="Saved builds" onClick={() => setModal('builds')} />
          <IconButton icon={Smartphone} label={remote.hasPhone ? 'Phone remote (connected)' : 'Phone remote'} active={remote.hasPhone} onClick={() => setModal('phone')} />
          <IconButton icon={Save} label="Save build" disabled={!canvasHtml && chat.length === 0} onClick={openSave} />
        </div>
        <Button variant="primary" disabled={!canvasHtml || !project} onClick={openPush}>
          Send to project
        </Button>
      </header>

      <div className="border-b border-line bg-white px-3 py-1.5 md:hidden">
        <Tabs
          label="Studio view"
          value={mobileView}
          onChange={setMobileView}
          options={[
            { id: 'chat', label: 'Conversation' },
            { id: 'canvas', label: 'Canvas' }
          ]}
        />
      </div>

      <div className="flex min-h-0 flex-1">
        <section aria-label="Conversation" className={`${mobileView === 'chat' ? 'flex' : 'hidden'} w-full flex-col border-line bg-white md:flex md:w-80 md:shrink-0 md:border-r`}>
          <div className="flex-1 space-y-3 overflow-y-auto p-3">
            {projects?.length === 0 ? (
              <EmptyState
                icon={FolderGit2}
                title="Create a project first"
                action={
                  <Button variant="primary" onClick={() => setModal('project')}>
                    New project
                  </Button>
                }
              >
                What you build here goes into a project, so it can reach your code.
              </EmptyState>
            ) : (
              chat.length === 0 && (
                <div className="pt-1">
                  <p className="text-xs leading-relaxed text-muted">Press the microphone and describe what you want, or type it. Ask for changes the same way.</p>
                  <ul className="mt-3 space-y-1.5">
                    {EXAMPLES.map((example) => (
                      <li key={example}>
                        <button type="button" onClick={() => setText(example)} className="w-full rounded-md border border-line px-2.5 py-2 text-left text-xs text-ink hover:bg-subtle">
                          {example}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )}
            {chat.map((message, i) =>
              message.role === 'user' ? (
                <p key={i} className="ml-6 whitespace-pre-wrap break-words rounded-lg bg-subtle px-3 py-2 text-sm text-ink">
                  {message.content}
                </p>
              ) : (
                <p key={i} className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
                  {message.content}
                </p>
              )
            )}
            {isListening && <p className="ml-6 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-sm text-accent-strong">{voice.interim || 'Listening'}</p>}
            {isThinking && (
              <p role="status" className="flex items-center gap-2 text-xs text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Updating the canvas
              </p>
            )}
            <div ref={endRef} />
          </div>

          <div className="space-y-2 border-t border-line p-3">
            {(error || voice.error) && (
              <Notice
                tone="danger"
                onDismiss={() => {
                  setError('');
                  voice.clearError();
                }}
              >
                {error || voice.error}
              </Notice>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (isThinking || !text.trim()) return;
                voice.stop();
                setText('');
                runCommand(text);
              }}
              className="rounded-lg border border-line focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15"
            >
              <textarea
                rows={2}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form.requestSubmit();
                  }
                }}
                placeholder={canvasHtml ? 'Make the heading larger' : 'Describe what to build'}
                aria-label="Instruction"
                className="block w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-faint"
              />
              <div className="flex items-center gap-1.5 p-1.5">
                <Button
                  variant={isListening || isSpeaking ? 'dark' : 'outline'}
                  icon={isListening || isSpeaking ? Square : Mic}
                  disabled={isThinking || !project}
                  onClick={() => (isListening || isSpeaking ? voice.stop() : voice.start())}
                >
                  {isListening ? 'Stop' : isSpeaking ? 'Stop speaking' : 'Speak'}
                </Button>
                <button
                  type="submit"
                  aria-label="Send"
                  disabled={!text.trim() || isThinking || !project}
                  className="ml-auto flex h-8 w-8 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-strong disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              </div>
            </form>
            <div className="flex items-center gap-1">
              <IconButton
                icon={isSpeechOn ? Volume2 : VolumeX}
                label={isSpeechOn ? 'Mute spoken replies' : 'Turn on spoken replies'}
                onClick={() => {
                  if (isSpeechOn) voice.stopSpeech();
                  setIsSpeechOn((v) => !v);
                }}
              />
              <select
                aria-label="Reply voice"
                value={voiceId}
                disabled={!isSpeechOn}
                onChange={(e) => setVoiceId(e.target.value)}
                className="h-8 min-w-0 flex-1 rounded-md bg-transparent px-1 text-xs text-muted hover:bg-subtle disabled:opacity-50"
              >
                {STUDIO_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}, {v.style}
                  </option>
                ))}
              </select>
              <Button variant="ghost" disabled={!isSpeechOn || isListening || isThinking} onClick={() => voice.speak('This is how I sound.', { force: true })}>
                Test
              </Button>
            </div>
          </div>
        </section>

        <section aria-label="Canvas" className={`${mobileView === 'canvas' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`}>
          <div className="flex items-center gap-0.5 border-b border-line bg-white px-2 py-1">
            {VIEWPORTS.map((v) => (
              <IconButton key={v.id} icon={v.icon} label={v.label} active={viewport === v.id} onClick={() => setViewport(v.id)} />
            ))}
            <div className="ml-auto flex items-center">
              <IconButton icon={Undo2} label="Undo" disabled={past.length === 0} onClick={undo} />
              <IconButton icon={Code2} label="Code" active={isCodeOpen} disabled={!canvasHtml} onClick={() => setIsCodeOpen((v) => !v)} />
              <IconButton icon={Download} label="Download HTML" disabled={!canvasHtml} onClick={download} />
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1">
            <div className="min-w-0 flex-1 overflow-auto p-3 sm:p-5">
              {canvasHtml ? (
                <div className={`mx-auto h-full overflow-hidden rounded-lg border border-line bg-white ${VIEWPORTS.find((v) => v.id === viewport).className}`}>
                  {/* Without allow-same-origin, generated code cannot read the session token */}
                  <iframe title="Canvas preview" sandbox="allow-scripts allow-forms allow-modals" srcDoc={previewDoc} className="h-full w-full border-0 bg-white" />
                </div>
              ) : (
                <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-line">
                  <p className="text-sm text-faint">Your page appears here</p>
                </div>
              )}
            </div>
            {isCodeOpen && canvasHtml && (
              <aside aria-label="Code" className="absolute inset-0 z-10 flex flex-col border-l border-line bg-white lg:static lg:w-96 lg:shrink-0">
                <div className="flex items-center justify-between border-b border-line px-3 py-1">
                  <span className="font-mono text-2xs text-muted">HTML with Tailwind</span>
                  <Button variant="ghost" icon={copied ? Check : Copy} onClick={copyCode}>
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <pre className="code-light flex-1 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-xs leading-relaxed">
                  <code dangerouslySetInnerHTML={{ __html: highlighted }} />
                </pre>
              </aside>
            )}
          </div>
        </section>
      </div>

      {modal === 'project' && (
        <CreateProjectModal
          onClose={() => setModal(null)}
          onCreated={(created) => {
            addProject(created);
            remote.emit('studio:project_created', { project: created });
            setModal(null);
          }}
        />
      )}
      {modal === 'builds' && (
        <BuildsModal
          currentId={build.id}
          onOpen={openBuild}
          onDeleted={(id) => id === build.id && setBuild((prev) => ({ ...prev, id: null }))}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'phone' && <PhoneModal remote={remote} roomCode={roomCode} onChangeRoom={changeRoom} email={user.email} onClose={() => setModal(null)} />}
      {modal === 'push' && project && <PushModal project={project} canvasHtml={canvasHtml} onClose={() => setModal(null)} />}
      {modal === 'save' && <SaveModal initialTitle={build.title || chat[0]?.content.slice(0, 48) || ''} onSave={save} onClose={() => setModal(null)} />}
    </div>
  );
}

function SaveModal({ initialTitle, onSave, onClose }) {
  const [title, setTitle] = useState(initialTitle);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setIsSaving(true);
    setError('');
    try {
      await onSave(title.trim());
    } catch (err) {
      setError(errorText(err, 'Could not save this build.'));
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title="Save build"
      description="Keeps the canvas and the conversation."
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="save-build" loading={isSaving} disabled={!title.trim()}>
            Save
          </Button>
        </>
      }
    >
      <form id="save-build" onSubmit={submit} className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <Field label="Name">
          <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </Field>
      </form>
    </Modal>
  );
}

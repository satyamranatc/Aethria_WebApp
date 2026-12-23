import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowUp, AudioLines, Loader2, Mic, PanelLeft, Plus, Square, Trash2 } from 'lucide-react';
import SEOHead from '../components/common/SEOHead';
import MessageBubble from '../components/chat/MessageBubble';
import { IconButton } from '../components/ui';
import { VEDANTA_SCIENCE_QUOTES } from '../constants/quotes';

const STARTERS = [
  'Review this function for race conditions and suggest a fix',
  'Design an idempotent webhook handler in Express with retries',
  'Compare optimistic and pessimistic locking for an inventory service'
];
const DAY = 24 * 60 * 60 * 1000;

function groupByDay(sessions) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const groups = { Today: [], Yesterday: [], Earlier: [] };
  for (const session of sessions) {
    const time = new Date(session.updatedAt || session.createdAt || Date.now()).getTime();
    groups[time >= midnight ? 'Today' : time >= midnight - DAY ? 'Yesterday' : 'Earlier'].push(session);
  }
  return Object.entries(groups).filter(([, list]) => list.length > 0);
}

export default function ChatWorkspace({
  messages,
  isLoading,
  promptText,
  onChangePrompt,
  onSendMessage,
  isListening,
  onToggleListening,
  speakingMessageId,
  onSpeak,
  onStopAudio,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  isAuthenticated,
  onOpenContinuousVoice,
  onOpenAuth
}) {
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const [isListOpen, setIsListOpen] = useState(() => window.innerWidth >= 1024);
  const [query, setQuery] = useState('');
  const [quote] = useState(() => VEDANTA_SCIENCE_QUOTES[Math.floor(Math.random() * VEDANTA_SCIENCE_QUOTES.length)]);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  // Open the conversation named in the link, once it has loaded
  const routeExists = sessions.some((s) => s.id === sessionId);
  useEffect(() => {
    if (routeExists) onSelectSession(sessionId);
  }, [sessionId, routeExists, onSelectSession]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, isLoading]);

  useEffect(() => {
    const input = inputRef.current;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  }, [promptText]);

  const select = (id) => {
    onSelectSession(id);
    navigate(`/chat/${id}`);
    if (window.innerWidth < 1024) setIsListOpen(false);
  };
  const startNew = () => {
    onNewSession();
    navigate('/chat');
    if (window.innerWidth < 1024) setIsListOpen(false);
    inputRef.current?.focus();
  };
  const remove = (session) => {
    if (!window.confirm(`Delete "${session.title}"? This cannot be undone.`)) return;
    onDeleteSession(session.id);
    if (session.id === activeSessionId) navigate('/chat');
  };

  const listed = sessions.filter((s) => s.messages.length > 0 && s.title.toLowerCase().includes(query.trim().toLowerCase()));
  const active = sessions.find((s) => s.id === activeSessionId);

  return (
    <div className="relative flex h-full">
      <SEOHead title="Chat | Aethria" description="Engineering chat with code, voice and maps." canonicalUrl="https://www.aethria.in/chat" />

      {isListOpen && (
        <aside aria-label="Conversations" className="absolute inset-y-0 left-0 z-20 flex w-64 flex-col border-r border-line bg-white shadow-lg lg:static lg:shadow-none">
          <div className="border-b border-line p-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter conversations"
              aria-label="Filter conversations"
              className="h-8 w-full rounded-md bg-subtle px-2.5 text-xs outline-none placeholder:text-faint focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {groupByDay(listed).map(([label, list]) => (
              <section key={label} className="mb-3">
                <h2 className="px-2 py-1 text-2xs font-semibold text-faint">{label}</h2>
                <ul>
                  {list.map((session) => (
                    <li key={session.id} className={`group flex items-center rounded-md ${session.id === activeSessionId ? 'bg-accent-soft' : 'hover:bg-subtle'}`}>
                      <button
                        type="button"
                        onClick={() => select(session.id)}
                        className={`min-w-0 flex-1 truncate px-2 py-1.5 text-left text-xs ${session.id === activeSessionId ? 'font-semibold text-accent-strong' : 'text-ink'}`}
                      >
                        {session.title}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${session.title}`}
                        onClick={() => remove(session)}
                        className="mr-1 rounded p-1 text-faint opacity-100 hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 lg:opacity-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {listed.length === 0 && <p className="px-2 py-4 text-xs text-muted">{query ? 'No match.' : 'Your conversations appear here.'}</p>}
          </div>
          {!isAuthenticated && (
            <p className="border-t border-line p-3 text-2xs text-muted">
              These are kept in this browser only.{' '}
              <button type="button" onClick={() => onOpenAuth()} className="font-semibold text-accent hover:underline">
                Sign in to save them
              </button>
            </p>
          )}
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-1 border-b border-line bg-white px-2 py-1.5">
          <IconButton icon={PanelLeft} label="Conversations" active={isListOpen} onClick={() => setIsListOpen((v) => !v)} />
          <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-bold text-ink">{messages.length > 0 ? active?.title : 'New conversation'}</h1>
          <IconButton icon={Plus} label="New conversation" onClick={startNew} />
        </header>

        <div className="flex-1 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center px-5 py-10">
              <h2 className="text-2xl font-bold tracking-tight text-ink">What are you working on?</h2>
              <p className="mt-1.5 text-sm text-muted">For answers from your own codebase, open the project and use its assistant.</p>
              <ul className="mt-6 space-y-1.5">
                {STARTERS.map((starter) => (
                  <li key={starter}>
                    <button
                      type="button"
                      onClick={() => {
                        onChangePrompt(starter);
                        inputRef.current?.focus();
                      }}
                      className="w-full rounded-md border border-line bg-white px-3.5 py-2.5 text-left text-sm text-ink hover:border-faint"
                    >
                      {starter}
                    </button>
                  </li>
                ))}
              </ul>
              <figure className="mt-10 text-xs leading-relaxed text-faint">
                <blockquote>{quote.quote}</blockquote>
                <figcaption className="mt-1 font-semibold">{quote.author}</figcaption>
              </figure>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
              {messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  speakingMessageId={speakingMessageId}
                  onSpeak={onSpeak}
                  onStopAudio={onStopAudio}
                  onOpenInCanvas={(prompt) => navigate('/canvas', { state: { prompt } })}
                />
              ))}
              {isLoading && (
                <p role="status" className="flex items-center gap-2 text-xs text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Writing an answer
                </p>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSendMessage();
          }}
          className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-5"
        >
          <div className="rounded-xl border border-line bg-white p-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
            <textarea
              ref={inputRef}
              rows={1}
              value={promptText}
              onChange={(e) => onChangePrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  onSendMessage();
                }
              }}
              placeholder={isListening ? 'Listening' : 'Ask, or paste code'}
              aria-label="Message"
              className="block max-h-[200px] w-full resize-none bg-transparent px-2 py-1.5 text-sm leading-relaxed outline-none placeholder:text-faint"
            />
            <div className="flex items-center gap-1">
              <IconButton icon={isListening ? Square : Mic} label={isListening ? 'Stop dictation' : 'Dictate'} active={isListening} onClick={onToggleListening} />
              <IconButton icon={AudioLines} label="Voice conversation" onClick={onOpenContinuousVoice} />
              <button
                type="submit"
                aria-label="Send"
                disabled={!promptText.trim() || isLoading}
                className="ml-auto flex h-8 w-8 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-strong disabled:opacity-40"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

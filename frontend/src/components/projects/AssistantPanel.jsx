import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, FileDiff, Loader2, X } from 'lucide-react';
import FormattedMessage from '../chat/FormattedMessage';
import { IconButton, Notice, Tabs } from '../ui';

const MODES = [
  { id: 'ask', label: 'Ask' },
  { id: 'edit', label: 'Edit code' }
];

export default function AssistantPanel({ messages, isBusy, activePath, onAsk, onEdit, onOpenSource, onOpenChange, onApplyCode, onClose }) {
  const [mode, setMode] = useState('ask');
  const [text, setText] = useState('');
  const [onlyOpenFile, setOnlyOpenFile] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, isBusy]);

  const submit = (event) => {
    event?.preventDefault();
    const value = text.trim();
    if (!value || isBusy) return;
    setText('');
    if (mode === 'ask') onAsk(value);
    else onEdit(value, onlyOpenFile ? activePath : '');
  };

  const fileName = activePath?.split('/').pop();
  const suggestions =
    mode === 'ask'
      ? [...(fileName ? [`What does ${fileName} do, and what depends on it?`] : []), 'How does a request travel through this codebase?', 'Where are errors swallowed or ignored?']
      : [...(fileName ? [`Add input validation and error handling to ${fileName}`] : []), 'Add a health check endpoint', 'Add a README section on running this locally'];

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <Tabs label="Assistant mode" options={MODES} value={mode} onChange={setMode} />
        <IconButton icon={X} label="Close assistant" onClick={onClose} />
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {messages.length === 0 && (
          <div className="pt-2">
            <p className="text-xs leading-relaxed text-muted">
              {mode === 'ask'
                ? 'Answers come from the files most relevant to your question, and list the lines they used.'
                : 'Describe a change. You get a diff for each file to approve or reject.'}
            </p>
            <ul className="mt-3 space-y-1.5">
              {suggestions.map((s) => (
                <li key={s}>
                  <button type="button" onClick={() => setText(s)} className="w-full rounded-md border border-line px-2.5 py-2 text-left text-xs text-ink hover:bg-subtle">
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((message) =>
          message.role === 'user' ? (
            <p key={message.id} className="ml-6 whitespace-pre-wrap break-words rounded-lg bg-subtle px-3 py-2 text-sm text-ink">
              {message.content}
            </p>
          ) : message.isError ? (
            <Notice key={message.id} tone="danger">
              {message.content}
            </Notice>
          ) : (
            <div key={message.id} className="min-w-0 break-words">
              <FormattedMessage content={message.content} isAssistant onApplyCode={onApplyCode} />
              {message.changes?.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {message.changes.map((change) => (
                    <li key={change._id}>
                      <button
                        type="button"
                        onClick={() => onOpenChange(change._id)}
                        className="flex w-full items-center gap-2 rounded-md border border-line px-2.5 py-1.5 text-left font-mono text-2xs font-medium text-accent hover:bg-subtle"
                      >
                        <FileDiff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{change.path}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {message.skipped?.length > 0 && (
                <div className="mt-2">
                  <Notice>
                    Left out: {message.skipped.map((s) => `${s.path} (${s.reason})`).join(', ')}
                  </Notice>
                </div>
              )}
              {message.sources?.length > 0 && (
                <details className="mt-2 text-2xs text-muted">
                  <summary className="cursor-pointer font-medium">
                    Read {message.sources.length} {message.sources.length === 1 ? 'excerpt' : 'excerpts'}
                  </summary>
                  <ul className="mt-1 space-y-0.5">
                    {message.sources.map((s, i) => (
                      <li key={i}>
                        <button type="button" onClick={() => onOpenSource(s)} className="break-all text-left font-mono text-accent hover:underline">
                          {s.path}:{s.start}-{s.end}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )
        )}
        {isBusy && (
          <p role="status" className="flex items-center gap-2 text-xs text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Reading the code
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form onSubmit={submit} className="border-t border-line p-3">
        <div className="rounded-lg border border-line focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
          <textarea
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && submit(e)}
            placeholder={mode === 'ask' ? 'Ask about this codebase' : 'Describe the change'}
            aria-label={mode === 'ask' ? 'Question' : 'Change to make'}
            className="block w-full resize-none bg-transparent px-3 py-2 text-sm outline-none placeholder:text-faint"
          />
          <div className="flex items-center justify-between gap-2 p-1.5">
            {mode === 'edit' && activePath ? (
              <label className="flex min-w-0 items-center gap-1.5 pl-1.5 text-2xs text-muted">
                <input type="checkbox" checked={onlyOpenFile} onChange={(e) => setOnlyOpenFile(e.target.checked)} className="accent-accent" />
                <span className="truncate">Focus on {fileName}</span>
              </label>
            ) : (
              <span />
            )}
            <button
              type="submit"
              aria-label="Send"
              disabled={!text.trim() || isBusy}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent text-white hover:bg-accent-strong disabled:opacity-40"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

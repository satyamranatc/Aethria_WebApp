import React, { useState } from 'react';
import { Check, Copy, Square, Volume2, Workflow } from 'lucide-react';
import FormattedMessage from './FormattedMessage';
import { Notice } from '../ui';

const ARCHITECTURE = /\b(architecture|database|server|load balancer|microservices?|queue|cache|gateway)\b/i;
const actionClass = 'flex h-7 items-center gap-1.5 rounded px-2 text-2xs font-semibold text-muted transition-colors hover:bg-subtle hover:text-ink';

export default function MessageBubble({ message, speakingMessageId, onSpeak, onStopAudio, onOpenInCanvas }) {
  const [copied, setCopied] = useState(false);
  const isSpeaking = speakingMessageId === message.id;

  if (message.role === 'user') {
    return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-lg bg-line/70 px-4 py-2.5 text-sm leading-relaxed text-ink">{message.content}</p>;
  }
  if (message.isError) return <Notice tone="danger">{message.content}</Notice>;

  const copy = () => {
    navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <article className="min-w-0 break-words">
      <FormattedMessage content={message.content} isAssistant />
      <div className="-ml-2 mt-1 flex flex-wrap items-center">
        <button type="button" onClick={copy} className={actionClass}>
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" onClick={() => (isSpeaking ? onStopAudio() : onSpeak(message.content, message.id))} className={actionClass}>
          {isSpeaking ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          {isSpeaking ? 'Stop' : 'Read aloud'}
        </button>
        {ARCHITECTURE.test(message.content) && (
          <button type="button" onClick={() => onOpenInCanvas(message.content)} className={actionClass}>
            <Workflow className="h-3.5 w-3.5" />
            Draw as map
          </button>
        )}
      </div>
    </article>
  );
}

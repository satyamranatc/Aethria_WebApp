import React, { useEffect, useRef } from 'react';
import { Loader2, Mic, MicOff, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import { Button, IconButton, Notice, Tabs } from '../ui';

const STATES = {
  listening: { label: 'Listening', hint: 'Speak naturally. You can interrupt at any time.', icon: Mic },
  thinking: { label: 'Thinking', hint: 'Working on your answer.', icon: Loader2 },
  speaking: { label: 'Speaking', hint: 'Start talking to interrupt.', icon: Volume2 },
  paused: { label: 'Paused', hint: 'Resume when you are ready.', icon: Pause }
};
const MUTED = { label: 'Microphone off', hint: 'Turn it on to keep talking.', icon: MicOff };
const CONNECTING = { label: 'Connecting', hint: 'Allow the microphone if your browser asks.', icon: Loader2 };

export default function ContinuousVoiceOverlay({
  onClose,
  voiceState,
  isMuted,
  micVolume = 0,
  currentLiveTranscript = '',
  lastAssistantReply = '',
  voiceGender = 'female',
  onToggleMute,
  onTogglePause,
  onSelectVoiceGender,
  onReplayLast,
  errorMessage = null
}) {
  const panelRef = useRef(null);

  useEffect(() => {
    const previous = document.activeElement;
    panelRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const isPaused = voiceState === 'paused';
  const isListening = voiceState === 'listening' && !isMuted;
  const state = isMuted && voiceState === 'listening' ? MUTED : STATES[voiceState] || CONNECTING;
  const Icon = state.icon;
  const caption = currentLiveTranscript || (voiceState === 'speaking' ? lastAssistantReply : '');

  return (
    <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Voice conversation" className="fixed inset-0 z-50 flex flex-col bg-canvas text-ink outline-none">
      <header className="flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-2.5">
        <h2 className="text-sm font-bold">Voice conversation</h2>
        <Tabs
          label="Voice"
          value={voiceGender}
          onChange={onSelectVoiceGender}
          options={[
            { id: 'female', label: 'Female' },
            { id: 'male', label: 'Male' }
          ]}
        />
      </header>

      <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-8 text-center">
        <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
          {/* The ring follows the microphone level, so people can see they are being heard */}
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-accent-soft transition-transform duration-150"
            style={{ transform: `scale(${isListening ? 1 + Math.min(micVolume * 0.6, 0.4) : 1})` }}
          />
          <span className={`relative flex h-20 w-20 items-center justify-center rounded-full ${isPaused || isMuted ? 'border border-line bg-white text-muted' : 'bg-accent text-white'}`}>
            <Icon className={`h-7 w-7 ${Icon === Loader2 ? 'animate-spin' : ''}`} />
          </span>
        </div>
        <p role="status" className="mt-6 text-lg font-bold">
          {state.label}
        </p>
        <p className="mt-1 text-sm text-muted">{state.hint}</p>
        <p className="mt-8 line-clamp-6 min-h-16 max-w-xl text-lg leading-relaxed">{caption}</p>
        {errorMessage && (
          <div className="mt-4 w-full max-w-md text-left">
            <Notice tone="danger">{errorMessage}</Notice>
          </div>
        )}
      </div>

      <footer className="flex items-center justify-center gap-2 border-t border-line bg-white px-4 py-3">
        <IconButton icon={isMuted ? MicOff : Mic} label={isMuted ? 'Turn microphone on' : 'Turn microphone off'} active={isMuted} onClick={onToggleMute} />
        <IconButton icon={isPaused ? Play : Pause} label={isPaused ? 'Resume' : 'Pause'} active={isPaused} onClick={onTogglePause} />
        <IconButton icon={RotateCcw} label="Repeat the last answer" disabled={!lastAssistantReply} onClick={onReplayLast} />
        <Button variant="dark" className="ml-2" onClick={onClose}>
          End conversation
        </Button>
      </footer>
    </div>
  );
}

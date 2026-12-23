import React from 'react';
import { Mic, MicOff, Command, Send } from 'lucide-react';
import { SAMPLE_PROMPTS } from '../../constants';

export default function ChatInput({
  promptText,
  onChangePrompt,
  onSubmit,
  isListening,
  onToggleListening,
  isLoading
}) {
  return (
    <div className="p-4 sm:p-5 border-t border-black/[0.05] bg-white">
      {/* Input Field Container */}
      <div className="flex items-center gap-2 p-2 rounded-lg bg-subtle border border-black/[0.06] focus-within:border-[#0071E3]/50 focus-within:bg-white focus-within:ring-4 focus-within:ring-[#0071E3]/10 transition-all">
        {/* Voice Input Mic Toggle */}
        <button
          type="button"
          onClick={onToggleListening}
          className={`p-2.5 rounded-xl transition-all cursor-pointer ${
            isListening
              ? 'bg-danger text-white shadow-md shadow-danger/30 animate-pulse'
              : 'bg-white text-ink shadow-sm hover:bg-[#E8E8ED]'
          }`}
          title={isListening ? 'Stop listening' : 'Start voice input'}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        {/* Text Input */}
        <input
          type="text"
          value={promptText}
          onChange={(e) => onChangePrompt(e.target.value)}
          placeholder={isListening ? 'Listening... speak clearly into your mic' : 'Ask VoiceBox anything...'}
          className="flex-1 bg-transparent px-2 text-sm text-ink placeholder:text-faint outline-none font-normal"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onSubmit();
            }
          }}
          disabled={isLoading}
        />

        {/* Keyboard shortcut hint */}
        <div className="hidden sm:flex items-center gap-1 text-2xs font-mono text-faint bg-white px-2 py-1 rounded-lg border border-black/[0.05]">
          <Command className="w-3 h-3" />
          <span>Enter</span>
        </div>

        {/* Send Button */}
        <button
          type="button"
          onClick={() => onSubmit()}
          disabled={!promptText.trim() || isLoading}
          className="p-2.5 rounded-xl bg-ink text-white hover:bg-black active:scale-95 transition-all shadow-sm cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
          title="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </div>

      {/* Suggestion Chips */}
      <div className="mt-3 pt-3 border-t border-black/[0.04] flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
        <span className="text-2xs font-medium text-faint whitespace-nowrap">Suggestions:</span>
        {SAMPLE_PROMPTS.map((prompt, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => onSubmit(prompt)}
            className="text-2xs text-[#424245] hover:text-ink bg-subtle hover:bg-line px-3 py-1 rounded-full whitespace-nowrap transition-colors border border-black/[0.03] cursor-pointer"
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}

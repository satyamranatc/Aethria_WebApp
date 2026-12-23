import React from 'react';
import { ChevronRight } from 'lucide-react';

export default function HeroSection() {
  return (
    <section id="overview" className="pt-16 md:pt-24 pb-12 px-6 text-center">
      <div className="max-w-4xl mx-auto">
        {/* Pill Tag */}
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/80 border border-black/[0.07] shadow-sm backdrop-blur-md mb-6 transition-transform hover:scale-[1.02] cursor-default">
          <span className="w-2 h-2 rounded-full bg-[#0071E3]" />
          <span className="text-[12px] font-medium text-muted tracking-tight">
            Welcome to VoiceBox AI Chat
          </span>
          <span className="text-2xs text-[#0071E3] font-semibold flex items-center gap-0.5">
            Powered by Groq LPUs <ChevronRight className="w-3 h-3" />
          </span>
        </div>

        {/* Grand Headline */}
        <h1 className="text-4xl sm:text-6xl md:text-7xl font-semibold tracking-[-0.035em] text-ink leading-[1.08] mb-6">
          Welcome to VoiceBox. <br className="hidden sm:inline" />
          <span className="bg-gradient-to-r from-ink via-[#3A3A3C] to-faint bg-clip-text text-transparent">
            Intelligence, spoken and heard.
          </span>
        </h1>

        {/* Subtitle */}
        <p className="text-lg sm:text-xl text-muted max-w-2xl mx-auto font-normal leading-relaxed tracking-[-0.015em]">
          Experience conversational intelligence running on lightning-fast Groq acceleration with natural voice synthesis and spatial acoustic precision.
        </p>
      </div>
    </section>
  );
}

import React from 'react';
import { CAPABILITIES } from '../../constants';

export default function FeatureSection() {
  return (
    <section id="features" className="py-20 px-6 bg-subtle border-y border-black/[0.04]">
      <div className="max-w-5xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-14">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-faint mb-2">
            Features
          </h2>
          <p className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em] text-ink">
            Built for speed and simplicity.
          </p>
        </div>

        {/* 3 Bento Cards */}
        <div className="grid md:grid-cols-3 gap-6">
          {CAPABILITIES.map((cap, i) => {
            const Icon = cap.icon;
            return (
              <div
                key={i}
                className="bg-white rounded-xl p-8 border border-black/[0.06] shadow-sm hover:shadow-sm transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="w-12 h-12 rounded-lg bg-subtle border border-black/[0.04] flex items-center justify-center mb-6 text-ink">
                    <Icon className="w-6 h-6 text-[#0071E3]" />
                  </div>
                  <span className="text-2xs font-semibold text-faint  block mb-2">
                    {cap.badge}
                  </span>
                  <h3 className="text-xl font-semibold text-ink tracking-tight mb-3">
                    {cap.title}
                  </h3>
                  <p className="text-sm text-muted leading-relaxed">
                    {cap.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

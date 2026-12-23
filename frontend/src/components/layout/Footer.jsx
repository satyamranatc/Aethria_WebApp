import React from 'react';
import { Smartphone } from 'lucide-react';
import { APK_DOWNLOAD_URL } from '../../constants';

export default function Footer() {
  return (
    <footer className="border-t border-black/[0.06] bg-white py-10 px-6 text-xs text-faint">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-2 flex-wrap">
          <img src="/Logo.png" alt="Aethria" className="w-5 h-5 object-contain rounded" />
          <span className="font-semibold text-ink">Aethria AI</span>
          <span>&mdash;</span>
          <span>
            Developed by{' '}
            <a
              href="https://satyamrana.in"
              target="_blank"
              rel="noopener noreferrer author"
              className="text-ink font-medium hover:text-accent hover:underline underline-offset-2 transition-colors"
            >
              Satyam Rana
            </a>
          </span>
          <span>&copy; {new Date().getFullYear()}</span>
        </div>

        <div className="flex items-center gap-6 flex-wrap">
          <a
            href={APK_DOWNLOAD_URL}
            className="flex items-center gap-1.5 text-ink hover:text-accent transition-colors font-medium no-underline"
          >
            <Smartphone className="w-3.5 h-3.5 text-accent" />
            <span>Android APK</span>
          </a>
          <span className="hover:text-ink transition-colors cursor-pointer">Architecture</span>
          <span className="hover:text-ink transition-colors cursor-pointer">Security</span>
          <span className="hover:text-ink transition-colors cursor-pointer">Neural Voice</span>
          <div className="flex items-center gap-1.5 text-[#248A3D] font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-ok" />
            <span>Groq LPU Online</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

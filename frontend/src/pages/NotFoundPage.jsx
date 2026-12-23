import React from 'react';
import { Link } from 'react-router-dom';
import SEOHead from '../components/common/SEOHead';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas p-6 text-center">
      <SEOHead title="Page not found | Aethria" description="This page does not exist." canonicalUrl="https://www.aethria.in/404" />
      <h1 className="text-2xl font-bold tracking-tight text-ink">Page not found</h1>
      <p className="mt-1.5 text-sm text-muted">The link may be old, or the page may have moved.</p>
      <div className="mt-6 flex gap-5 text-sm font-semibold text-accent">
        <Link to="/projects" className="hover:underline">
          Projects
        </Link>
        <Link to="/" className="hover:underline">
          Home
        </Link>
      </div>
    </div>
  );
}

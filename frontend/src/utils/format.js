export const errorText = (error, fallback = 'Something went wrong. Please try again.') =>
  error?.response?.data?.error || (error?.code === 'ERR_NETWORK' ? 'Could not reach the Aethria server.' : error?.message) || fallback;

export function timeAgo(value) {
  if (!value) return 'never';
  const seconds = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (Number.isNaN(seconds)) return 'never';
  if (seconds < 60) return 'just now';
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60]
  ];
  const [unit, size] = units.find(([, s]) => seconds >= s);
  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.floor(seconds / size), unit);
}

/** True when the VS Code extension has synced this project */
export const isLinked = (project) => Boolean(project?.workspaceLinkedAt || project?.workspacePath);

export const scoreTone = (score) => (score >= 80 ? 'ok' : score >= 50 ? 'warn' : 'danger');

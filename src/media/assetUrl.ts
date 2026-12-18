/**
 * Resolve a path relative to the app's base URL. The app is served from a sub-path on GitHub
 * Pages (vite `base: '/Framecraft/'`), so root-relative URLs like '/src/...' break in production.
 */
export function assetUrl(path: string): string {
  const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
  return `${base.replace(/\/?$/, '/')}${path.replace(/^\//, '')}`;
}

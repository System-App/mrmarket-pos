import { signal } from '@preact/signals';

function current(): string {
  const h = location.hash.replace(/^#/, '');
  return h.startsWith('/') ? h : '/sale';
}

export const route = signal<string>(current());

window.addEventListener('hashchange', () => {
  route.value = current();
});

export function navigate(path: string): void {
  if (current() !== path) location.hash = path;
  route.value = path;
}

/** '/customers/abc' with pattern '/customers/:id' -> { id: 'abc' } */
export function match(pattern: string, path = route.value): Record<string, string> | null {
  const p = pattern.split('/');
  const a = path.split('?')[0].split('/');
  if (p.length !== a.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(a[i]);
    else if (p[i] !== a[i]) return null;
  }
  return params;
}

export function startsWith(prefix: string, path = route.value): boolean {
  const p = path.split('?')[0];
  return p === prefix || p.startsWith(prefix + '/');
}

/** Reads ?name=value from the current hash route. */
export function queryParam(name: string, path = route.value): string | null {
  const q = path.split('?')[1];
  if (!q) return null;
  return new URLSearchParams(q).get(name);
}

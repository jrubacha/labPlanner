import { signal } from '@preact/signals';

/** Hash routes: #/items, #/vendors/<id>, ... */
function parse(): string[] {
  const h = location.hash.replace(/^#\/?/, '');
  return h ? h.split('/').map(decodeURIComponent) : ['items'];
}

export const route = signal<string[]>(parse());
window.addEventListener('hashchange', () => (route.value = parse()));

export function navigate(...parts: string[]) {
  location.hash = '#/' + parts.map(encodeURIComponent).join('/');
}

export function href(...parts: string[]): string {
  return '#/' + parts.map(encodeURIComponent).join('/');
}

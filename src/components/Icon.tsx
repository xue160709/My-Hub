import React from 'react';

const paths: Record<string, string> = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  work: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM2 11q10 4 20 0M12 12v3',
  rest: 'M3 9h14v5a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 10h2a3 3 0 0 1 0 6h-2M6 3v2m4-2v2m4-2v2',
  remove: 'M5 12h14',
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  history: 'M3 4v6h6 M3.5 10a9 9 0 1 1 1 7 M12 7v5l3 2',
  settings: 'M3 6h3m4 0h11M3 18h11m4 0h3M8 4a2 2 0 1 0 .001 4A2 2 0 0 0 8 4m8 12a2 2 0 1 0 .001 4A2 2 0 0 0 16 16',
  folder: 'M2 7V5a1 1 0 0 1 1-1h6l2 3h10a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z',
  close: 'm6 6 12 12M18 6 6 18',
  add: 'M12 5v14M5 12h14',
  delete: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  edit: 'm4 16 12-12 4 4L8 20l-5 1zM14 6l4 4',
  bookmark_add: 'M6 3h12v18l-6-4-6 4zM9 10h6m-3-3v6',
  visibility_off: 'm3 3 18 18M6 6c-2 1-3 3-5 6 6 8 12 8 16 5M10 5c5-1 9 1 13 7l-3 3',
  collections_bookmark: 'M6 3h15v15H6zM3 7v14h14M10 9h7m-7 4h4',
  schedule: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  chevron_left: 'm15 6-6 6 6 6',
  chevron_right: 'm9 6 6 6-6 6',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
};

export function Icon({ name, size = 20, className }: { name: string; size?: number; className?: string }) {
  return <svg width={size} height={size} className={className} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={name === 'more' ? 3.4 : 1.8} strokeLinecap="round"
    strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
    <path d={paths[name]} />
  </svg>;
}

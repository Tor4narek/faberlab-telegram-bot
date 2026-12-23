import React from 'react';

const paths = {
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  back: <><path d="m11 5-7 7 7 7M4 12h16"/></>,
  panel: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  grip: <>{[7,12,17].flatMap(y=>[9,15].map(x=><circle key={x+','+y} cx={x} cy={y} r="1.5" fill="currentColor" stroke="none"/>))}</>,
  trash: <><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></>,
  settings: <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/></>,
  undo: <><path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12"/></>,
  redo: <><path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  down: <path d="m6 9 6 6 6-6"/>,
  left: <path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>,
  center: <path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>,
  right: <path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>,
  photo: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.5"/><path d="m4 17 5-5 4 4 3-3 5 5"/></>,
  file: <><path d="M6 3h8l5 5v13H6z"/><path d="M14 3v6h5"/></>,
  smile: <><circle cx="12" cy="12" r="9"/><path d="M8 14c1 3 7 3 8 0M9 9h.01M15 9h.01"/></>,
  import: <><path d="M5 3h9l5 5v5M14 3v6h5M4 17h12m-4-4 4 4-4 4"/></>,
  text: <><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M7 9h10M7 13h10M7 17h6"/></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"/></>,
  number: <><path d="M9 6h11M9 12h11M9 18h11M3 5l2-1v4M3 12c0-2 4-2 4 0l-4 3h4"/></>,
  check: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 12 3 3 7-7"/></>,
  quote: <><path d="M4 12h6v6H4zM4 12c0-5 2-7 6-8M14 12h6v6h-6zM14 12c0-5 2-7 6-8"/></>,
  divider: <path d="M3 12h18"/>,
  details: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m9 8 4 4-4 4"/></>,
  table: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M10 4v16"/></>,
  map: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/></>,
  button: <><rect x="3" y="7" width="18" height="10" rx="3"/><path d="M8 12h8"/></>,
  link: <><path d="m9 15 6-6M8 17l-2 1a4 4 0 0 1-3-7l4-4a4 4 0 0 1 6 0M16 7l2-1a4 4 0 0 1 3 7l-4 4a4 4 0 0 1-6 0"/></>,
  code: <><path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16"/></>,
  math: <path d="M19 4H6l7 8-7 8h13"/>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></>,
  grid: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M3 12h18"/></>,
  video: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 6 3-6 3z"/></>,
  audio: <><path d="M9 17V5l10-2v12"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="16" cy="16" rx="3" ry="2"/></>,
  footnote: <><path d="M5 5h9M9 5v14M17 4v6M14 7h6"/></>,
};
export default function EditorIcon({ name }) {
  if (/^heading[1-6]$/.test(name)) return <span className="editor-heading-icon" aria-hidden="true">H{name.at(-1)}</span>;
  return <svg className="editor-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.text}</svg>;
}
export const blockIcon = {paragraph:'text',bullet:'list',number:'number',check:'check',quote:'quote',expandable:'quote',
  divider:'divider',details:'details',pullquote:'quote',table:'table',map:'map',buttons:'button',inlineButton:'button',
  button:'button',code:'code',math:'math',footnote:'footnote',section:'link',datetime:'calendar',footer:'text',
  photo:'photo',video:'video',audio:'audio',document:'file',gallery:'grid',collage:'grid',slideshow:'video'};

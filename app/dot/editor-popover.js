'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Menus live outside the scrolling canvas so they can open over the page.
export default function EditorPopover({ anchor, onClose, label, children, className = '' }) {
  const panel = useRef(null), close = useRef(onClose);
  const [style, setStyle] = useState({ visibility: 'hidden' });
  close.current = onClose;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !anchor) return;
    function place() {
      if (!el || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(className.includes('blocks-popover') ? 440 : className.includes('math-editor-popover') ? 340 : 260, window.innerWidth - 24);
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const above = spaceBelow < Math.min(el.scrollHeight, 280) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(100, Math.min(window.innerHeight - 24, above ? spaceAbove - 6 : spaceBelow - 6));
      const height = Math.min(el.scrollHeight, maxHeight);
      const top = above ? rect.top - height - 6 : rect.bottom + 6;
      setStyle({
        width, maxHeight,
        top: Math.max(12, Math.min(top, window.innerHeight - height - 12)),
        left: Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)),
        visibility: 'visible'
      });
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    function outside(e) {
      if (!el.contains(e.target) && !anchor.contains?.(e.target)) close.current();
    }
    function key(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        anchor.focus?.();
      }
    }
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    el.querySelector('[data-autofocus]')?.focus();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
    };
  }, [anchor, className]);
  if (typeof document === 'undefined' || !anchor) return null;
  return createPortal(<div ref={panel} className={'workspace-ui editor-popover ' + className}
    role="dialog" aria-label={label} style={style}>{children}</div>, document.body);
}

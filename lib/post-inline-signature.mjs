import { importMarkdown, exportMarkdown } from './post-blocks.mjs';

export function expandPostTemplate(template) {
  if (template.process !== 'post') return template;
  const values = {hashtags: template.hashtags || '', signature: template.signature || ''};
  return {...template, format: (template.format || '').replace(/\{(hashtags|signature)\}/g, (_, key) => values[key]),
    hashtags: '', signature: ''};
}

// Older documents store the signature outside the editor. Move it into each
// applicable text version once, keeping the original order and formatting.
export function materializePostSignature(document) {
  if (!document.signature?.trim() && !document.hashtags?.trim()) return document;
  const next = structuredClone(document);
  const footer = [next.hashtags, next.signature].filter(x => x?.trim()).join('\n\n');
  for (const body of [next, ...Object.values(next.variants || {})]) {
    if ((body.includeFooter ?? next.includeFooter) === false) continue;
    try {
      const tree = body.blockDocument || importMarkdown(body.markdown || '');
      const tail = importMarkdown(footer);
      body.blockDocument = {version: 2, blocks: [...tree.blocks, ...tail.blocks]};
      body.markdown = exportMarkdown(body.blockDocument);
    } catch {
      // Retain unsupported markup in the source view for manual repair.
      body.markdown = [body.blockDocument ? exportMarkdown(body.blockDocument) : body.markdown, footer]
        .filter(Boolean).join('\n\n');
      delete body.blockDocument;
    }
  }
  next.signature = '';
  next.hashtags = '';
  next.includeFooter = false;
  for (const body of Object.values(next.variants || {})) body.includeFooter = false;
  return next;
}

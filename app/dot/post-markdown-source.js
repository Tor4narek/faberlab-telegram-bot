'use client';
import { useEffect, useMemo, useRef } from 'react';
import { MDXEditor, diffSourcePlugin } from '@mdxeditor/editor';
import { EditorView } from '@codemirror/view';
import '@mdxeditor/editor/style.css';
import './post-markdown-source.css';

// Keep the raw source in MDXEditor's source mode. Workspace validates and imports
// it separately, so incomplete Markdown and Workspace block markers survive.
export default function PostMarkdownSource({value,onChange}){
  const editor=useRef(null),initial=useRef(value),last=useRef(value),change=useRef(onChange);
  change.current=onChange;
  const plugins=useMemo(()=>[diffSourcePlugin({viewMode:'source',
    codeMirrorExtensions:[EditorView.contentAttributes.of({'aria-label':'Markdown',role:'textbox','aria-multiline':'true'})]})],[]);
  useEffect(()=>{editor.current?.setMarkdown(initial.current);},[]);
  return <div className="workspace-markdown-source">
    <MDXEditor ref={editor} markdown="" plugins={plugins} onChange={text=>{
      if(text===last.current)return;
      last.current=text;change.current(text);
    }}/>
  </div>;
}

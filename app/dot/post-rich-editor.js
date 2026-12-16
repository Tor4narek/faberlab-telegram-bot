'use client';
import { useRef, useState } from 'react';
import { MDXEditor, toolbarPlugin, UndoRedo, BoldItalicUnderlineToggles, StrikeThroughSupSubToggles,
  BlockTypeSelect, ListsToggle, CreateLink, CodeToggle, InsertTable, InsertCodeBlock, InsertThematicBreak,
  headingsPlugin, listsPlugin, quotePlugin, linkPlugin, linkDialogPlugin, tablePlugin, codeBlockPlugin,
  thematicBreakPlugin, markdownShortcutPlugin, imagePlugin, directivesPlugin, GenericDirectiveEditor, codeMirrorPlugin,
  Separator, InsertImage } from '@mdxeditor/editor';
import '@mdxeditor/editor/style.css';

const directives = [
  ...['u','spoiler'].map(name=>({name,type:'textDirective',attributes:[],hasChildren:true,
    testNode:n=>n.type==='textDirective'&&n.name===name,Editor:GenericDirectiveEditor})),
  {name:'expandable',type:'containerDirective',attributes:[],hasChildren:true,
    testNode:n=>n.type==='containerDirective'&&n.name==='expandable',Editor:GenericDirectiveEditor}
];
export default function PostRichEditor({markdown,onChange,upload}) {
  const ref = useRef(null);
  const [menu,setMenu]=useState(false);
  const snippets=[['Заголовок','## Заголовок'],['Список','- Пункт'],['Цитата','> Цитата'],
    ['Таблица','| A | B |\n|---|---|\n| 1 | 2 |'],['Спойлер',':spoiler[Спойлер]'],
    ['Свёрнутая цитата',':::expandable\nЦитата\n:::'],['Разделитель','---']];
  function shortcuts(event) {
    if(event.key==='Escape'){setMenu(false);return;}
    if(event.key!=='/'||event.ctrlKey||event.metaKey||event.altKey)return;
    const selection=window.getSelection(), node=selection?.anchorNode;
    if(!node||!selection.isCollapsed)return;
    const before=(node.textContent||'').slice(0,selection.anchorOffset);
    if(before&&!/\s$/.test(before))return;
    event.preventDefault();setMenu(true);
  }
  const plugins = [
    headingsPlugin({allowedHeadingLevels:[1,2,3]}),listsPlugin(),quotePlugin(),linkPlugin(),linkDialogPlugin(),tablePlugin(),codeBlockPlugin(),
    codeMirrorPlugin({codeBlockLanguages:{'':'Текст',js:'JavaScript',ts:'TypeScript',python:'Python',json:'JSON',sql:'SQL',bash:'Bash'}}),
    thematicBreakPlugin(),markdownShortcutPlugin(),directivesPlugin({directiveDescriptors:directives,escapeUnknownTextDirectives:true}),
    imagePlugin({imageUploadHandler:async file=>'asset:'+(await upload(file)).id,
      imagePreviewHandler:async src=>src.startsWith('asset:')?'/api/workspace/v1/media/'+src.slice(6):'',
      disableImageResize:true}),
    toolbarPlugin({toolbarContents:()=> <><UndoRedo/><Separator/><BlockTypeSelect/><Separator/>
      <BoldItalicUnderlineToggles/><StrikeThroughSupSubToggles options={['Strikethrough']}/><CodeToggle/>
      <Separator/><ListsToggle/><CreateLink/><InsertImage/><InsertTable/><InsertCodeBlock/><InsertThematicBreak/></>})
  ];
  return <div className="post-rich-editor" onKeyDownCapture={shortcuts}>
    <MDXEditor ref={ref} markdown={markdown} onChange={onChange} plugins={plugins}
      onError={e=>console.warn('Markdown:',e.error)} />
    <div className="post-inserts">
      {menu&&<div role="menu" className="insert-menu">{snippets.map(([label,content])=>
        <button type="button" role="menuitem" key={label} onMouseDown={e=>e.preventDefault()} onClick={()=>{
          ref.current?.insertMarkdown(content);setMenu(false);
        }}>{label}</button>)}
        <button type="button" onClick={()=>setMenu(false)}>Закрыть</button></div>}
      <button type="button" onClick={()=>ref.current?.insertMarkdown(':spoiler[Спойлер]')}>+ Спойлер</button>
      <button type="button" onClick={()=>ref.current?.insertMarkdown('\n\n:::expandable\nСвёрнутая цитата\n:::\n\n')}>+ Свёрнутая цитата</button>
    </div>
  </div>;
}

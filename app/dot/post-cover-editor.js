'use client';
import { useEffect, useRef, useState } from 'react';
import { coverFrame, coverTemplates, coverTemplateById, defaultCoverFrame, defaultCoverTemplate } from '../../lib/cover-templates.mjs';
import EditorIcon from './editor-icon';
import EditorPopover from './editor-popover';
import FilePicker from './file-picker';
import { DialogActions, WorkspaceDialog } from './workspace-ui';
import './post-cover-editor.css';

const mediaRoot='/api/workspace/v1/media/';
const imageTypes='image/png,image/jpeg,image/webp';

export default function PostCover({cover,origin,postId,onChange,upload,request,fallbackTitle,retry}){
  const [menu,setMenu]=useState(null),[draft,setDraft]=useState(null),[uploading,setUploading]=useState(false),[error,setError]=useState('');
  const input=useRef(null);
  function open(template){
    setError('');setMenu(null);
    const current=cover.mode==='faber'?cover:{};
    setDraft({...current,mode:'faber',templateId:template.id,title:current.title||fallbackTitle,
      toolName:current.toolName||'',frame:coverFrame(current.frame),
      below:cover.below,spoiler:cover.spoiler});
  }
  async function uploadReady(file){
    if(!file)return;
    setUploading(true);setError('');setMenu(null);
    try{
      const media=await upload(file);
      onChange({mode:'upload',assetId:media.id,below:cover.below,spoiler:cover.spoiler});
      setDraft(null);
    }catch(error){setError(error.message||'Не удалось загрузить обложку');}
    finally{setUploading(false);}
  }
  const branded=cover.mode==='faber';
  const original=branded&&origin==='dot'&&postId?postId:null;
  return <section className="post-cover-panel" aria-label="Обложка поста">
    {cover.assetId?<button type="button" className="post-cover-thumbnail" aria-label="Открыть обложку" onClick={()=>{
      if(branded)open(coverTemplateById(cover.templateId)||defaultCoverTemplate);
      else {setError('');setDraft({...cover});}
    }}><img src={mediaRoot+cover.assetId} alt="Обложка поста"/></button>:null}
    <div className="post-cover-details">
      {cover.assetId&&<strong>Обложка поста</strong>}
      {!cover.assetId&&branded&&<span>Обложка ещё не собрана</span>}
      <div className="post-cover-actions">
        {cover.mode!=='none'&&<button type="button" disabled={uploading} onClick={()=>{
          if(branded)open(coverTemplateById(cover.templateId)||defaultCoverTemplate);
          else {setError('');setDraft({...cover});}
        }}>Редактировать обложку</button>}
        <button type="button" disabled={uploading} aria-expanded={!!menu} aria-haspopup="dialog"
          onClick={event=>setMenu(menu?null:event.currentTarget)}>
          <EditorIcon name={cover.mode==='none'?'plus':'photo'}/>
          {cover.mode==='none'?'Добавить обложку':'Сменить шаблон'}
          <EditorIcon name="down"/>
        </button>
        {branded&&original&&!cover.assetId&&<button type="button" onClick={retry}>Повторить подготовку Dot</button>}
      </div>
      {uploading&&!draft&&<span role="status">Загружаем обложку…</span>}
      {error&&!draft&&<span role="alert">{error}</span>}
    </div>
    <input ref={input} hidden type="file" accept={imageTypes} aria-label="Готовая обложка" onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';
      uploadReady(file);
    }}/>
    {menu&&<EditorPopover anchor={menu} label="Шаблоны обложек" className="cover-template-popover" onClose={()=>setMenu(null)}>
      {coverTemplates.map(template=><button type="button" key={template.id} onClick={()=>open(template)}>
        <span className="cover-template-swatch" aria-hidden="true"><i/></span>{template.label}
      </button>)}
      <button type="button" onClick={()=>{setMenu(null);input.current?.click();}}><EditorIcon name="file"/>Загрузить готовую</button>
    </EditorPopover>}
    {draft?.mode==='faber'&&<CoverEditor initial={draft} sourcePostId={original} request={request} upload={upload}
      onClose={()=>setDraft(null)} onApply={value=>{onChange(value);setDraft(null);}}/>}
    {draft?.mode==='upload'&&<WorkspaceDialog title="Готовая обложка" onClose={()=>{if(!uploading)setDraft(null);}}>
      <img className="ready-cover-preview" src={mediaRoot+draft.assetId} alt="Обложка поста"/>
      <FilePicker action="Заменить изображение" accept={imageTypes} attached disabled={uploading} onFile={uploadReady}/>
      {error&&<p role="alert">{error}</p>}
      <DialogActions><button type="button" disabled={uploading} onClick={()=>setDraft(null)}>Закрыть</button></DialogActions>
    </WorkspaceDialog>}
  </section>;
}

function CoverEditor({initial,sourcePostId,request,upload,onClose,onApply}){
  const [draft,setDraft]=useState(initial),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [sourceAvailable,setSourceAvailable]=useState(null);
  const sourceUrl=sourcePostId?'/api/workspace/v1/posts/'+sourcePostId+'/cover-source':null;
  const useSource=!draft.screenshotId&&sourceAvailable===true;
  const image=draft.screenshotId?mediaRoot+draft.screenshotId:useSource?sourceUrl:null;
  useEffect(()=>{
    if(!sourceUrl||initial.screenshotId){setSourceAvailable(false);return;}
    const source=new Image();
    source.onload=()=>setSourceAvailable(true);
    source.onerror=()=>setSourceAvailable(false);
    source.src=sourceUrl;
    return ()=>{source.onload=null;source.onerror=null;};
  },[sourceUrl,initial.screenshotId]);
  async function replace(file){
    setBusy(true);setError('');
    try{
      const media=await upload(file);
      setDraft(previous=>({...previous,screenshotId:media.id,frame:{...defaultCoverFrame}}));
    }catch(error){setError(error.message);}
    finally{setBusy(false);}
  }
  async function save(){
    if(!draft.title.trim()){setError('Введите заголовок обложки.');return;}
    setBusy(true);setError('');
    try{
      const result=await request('cover','POST',{title:draft.title,toolName:draft.toolName,
        templateId:draft.templateId,frame:draft.frame,assetId:draft.screenshotId||null,sourcePostId:useSource?sourcePostId:null});
      onApply({...draft,assetId:result.id,screenshotId:result.screenshotId||draft.screenshotId||null});
    }catch(error){setError(error.message||'Не удалось собрать обложку');setBusy(false);}
  }
  const template=coverTemplateById(draft.templateId)||defaultCoverTemplate;
  return <WorkspaceDialog title="Редактор обложки" className="cover-editor-dialog" size="wide" onClose={()=>{if(!busy)onClose();}}>
    <div className="cover-editor-layout">
      <CoverCanvas key={template.id} template={template} {...{draft,setDraft,image}} onEscape={()=>{if(!busy)onClose();}}/>
      <div className="cover-editor-controls">
        <strong>{template.label}</strong>
        {coverTemplates.length>1&&<label>Сменить шаблон<select value={draft.templateId}
          onChange={event=>setDraft({...draft,templateId:event.target.value})}>
          {coverTemplates.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>}
        <p>Нажмите на заголовок или плашку, чтобы отредактировать текст.</p>
        <FilePicker title="Скриншот" action={image?'Заменить скриншот':'Загрузить скриншот'}
          accept={imageTypes} attached={!!image} disabled={busy} onFile={replace}/>
        {sourceUrl&&sourceAvailable===null&&!draft.screenshotId&&<p role="status">Ищем исходный скриншот…</p>}
        {initial.assetId&&sourceAvailable===false&&!draft.screenshotId&&<p>Исходный скриншот недоступен. Загрузите файл для новой обложки.</p>}
        {image&&<fieldset>
          <legend>Кадр</legend>
          {[['zoom','Масштаб',1,3,.01],['x','По горизонтали',0,100,1],['y','По вертикали',0,100,1]].map(([key,label,min,max,step])=>
            <label key={key}>{label}<input type="range" min={min} max={max} step={step} disabled={busy} value={draft.frame[key]}
              onChange={event=>setDraft({...draft,frame:{...draft.frame,[key]:Number(event.target.value)}})}/></label>)}
          <button type="button" disabled={busy} onClick={()=>setDraft({...draft,frame:{...defaultCoverFrame}})}>Сбросить кадр</button>
        </fieldset>}
      </div>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    <DialogActions>
      <button type="button" disabled={busy} onClick={onClose}>Отмена</button>
      <button type="button" className="primary" disabled={busy||!draft.title.trim()||!!(sourceUrl&&sourceAvailable===null&&!draft.screenshotId)}
        onClick={save}>{busy?'Обрабатываем…':'Применить'}</button>
    </DialogActions>
  </WorkspaceDialog>;
}

function CoverCanvas({template,draft,setDraft,image,onEscape}){
  const area=useRef(null),iframe=useRef(null),drag=useRef(null);
  const [frameDocument,setFrameDocument]=useState(null),[scale,setScale]=useState(1);
  const current=useRef(draft),escape=useRef(onEscape);current.current=draft;escape.current=onEscape;
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setScale(entry.contentRect.width/template.width));
    observer.observe(area.current);
    return ()=>observer.disconnect();
  },[template.width]);
  useEffect(()=>{
    if(!frameDocument)return;
    const window=frameDocument.defaultView;
    const fields=[
      ['cover-title','title','Заголовок обложки',120],
      ['tool-name','toolName','Название инструмента',100]
    ];
    const cleanups=fields.map(([id,key,label,limit])=>{
      const field=frameDocument.getElementById(id);
      field.contentEditable='plaintext-only';
      field.setAttribute('role','textbox');
      field.setAttribute('aria-label',label);
      const input=()=>{
        const value=field.textContent.replace(/[\r\n]/g,' ').slice(0,limit);
        if(field.textContent!==value)field.textContent=value;
        setDraft(previous=>({...previous,[key]:value}));
        if(key==='title')window.faberCover.fitTitle();
      };
      const keydown=event=>{
        if(event.key==='Enter'){event.preventDefault();field.blur();}
      };
      field.addEventListener('input',input);
      field.addEventListener('keydown',keydown);
      return ()=>{field.removeEventListener('input',input);field.removeEventListener('keydown',keydown);};
    });
    const target=frameDocument.getElementById('tool-screenshot');
    target.draggable=false;
    const start=event=>{
      if(event.button!==0)return;
      const rect=target.parentElement.getBoundingClientRect();
      drag.current={id:event.pointerId,x:event.clientX,y:event.clientY,frame:current.current.frame,width:rect.width,height:rect.height};
      target.setPointerCapture(event.pointerId);
    };
    const move=event=>{
      const start=drag.current;
      if(!start||start.id!==event.pointerId)return;
      const frame=coverFrame({...start.frame,x:start.frame.x-(event.clientX-start.x)*100/start.width,
        y:start.frame.y-(event.clientY-start.y)*100/start.height});
      setDraft(previous=>({...previous,frame}));
    };
    const end=()=>{drag.current=null;};
    target.addEventListener('pointerdown',start);
    target.addEventListener('pointermove',move);
    target.addEventListener('lostpointercapture',end);
    const keydown=event=>{
      if(event.key==='Escape'){event.preventDefault();escape.current();}
    };
    frameDocument.addEventListener('keydown',keydown);
    frameDocument.body.dataset.editor='true';
    return ()=>{
      cleanups.forEach(cleanup=>cleanup());
      frameDocument.removeEventListener('keydown',keydown);
      target.removeEventListener('pointerdown',start);
      target.removeEventListener('pointermove',move);
      target.removeEventListener('lostpointercapture',end);
    };
  },[frameDocument,setDraft]);
  useEffect(()=>{
    const preview=frameDocument?.defaultView?.faberCover;
    if(!preview)return;
    preview.setTitle(draft.title);preview.setTool(draft.toolName);preview.setFrame(draft.frame);preview.setImage(image);
  },[frameDocument,draft,image]);
  return <div ref={area} className="cover-canvas" style={{aspectRatio:template.width+'/'+template.height}}>
    <iframe ref={iframe} title="Макет обложки" src={'/workspace/cover-templates/'+template.page}
      width={template.width} height={template.height} style={{transform:'scale('+scale+')'}}
      onLoad={()=>setFrameDocument(iframe.current?.contentDocument||null)}/>
  </div>;
}

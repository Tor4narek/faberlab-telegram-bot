'use client';
import { useEffect, useState } from 'react';
import { telegramThemeFromHash, workspaceTheme } from '../../lib/workspace-theme.mjs';
import './workspace-theme.css';

export function useWorkspaceTheme(){
  const [telegram,setTelegram]=useState(null),[mode,setMode]=useState('auto'),[loaded,setLoaded]=useState(false);
  useEffect(()=>{
    const scheme=telegramThemeFromHash(location.hash);
    setTelegram(scheme);
    try {const saved=localStorage.getItem('faber-workspace-theme');if(['auto','light','dark'].includes(saved))setMode(saved);}catch{}
    setLoaded(true);
    if(!scheme)return;
    let app,script,alive=true;
    const changed=()=>{if(alive&&['light','dark'].includes(app?.colorScheme))setTelegram(app.colorScheme);};
    const connect=()=>{
      if(!alive||app)return;
      app=window.Telegram?.WebApp;
      if(!app)return;
      changed();app.onEvent?.('themeChanged',changed);app.ready?.();
    };
    connect();
    if(!app){
      script=document.createElement('script');script.src='https://telegram.org/js/telegram-web-app.js';
      script.onload=connect;document.head.appendChild(script);
    }
    return ()=>{alive=false;app?.offEvent?.('themeChanged',changed);script?.remove();};
  },[]);
  useEffect(()=>{
    if(!loaded)return;
    const theme=telegram?workspaceTheme(mode,telegram):'dark';
    document.documentElement.dataset.workspaceTheme=theme;
    return ()=>{delete document.documentElement.dataset.workspaceTheme;};
  },[mode,telegram,loaded]);
  function changeMode(value){
    if(!['auto','light','dark'].includes(value))return;
    setMode(value);try {localStorage.setItem('faber-workspace-theme',value);}catch{}
  }
  const control=telegram?<label className="workspace-theme-control">Тема
    <select aria-label="Тема Workspace" value={mode} onChange={e=>changeMode(e.target.value)}>
      <option value="auto">Как в Telegram</option><option value="light">Светлая</option><option value="dark">Тёмная</option>
    </select></label>:null;
  return control;
}

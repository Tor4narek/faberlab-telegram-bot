'use client';
import { useRef, useState } from 'react';
import EditorIcon from './editor-icon';
import './file-picker.css';

export default function FilePicker({ title, action = 'Выбрать файл', accept, onFile, attached = false, hint = '', disabled = false }) {
  const input = useRef(null);
  const [name, setName] = useState('');
  return <div className="file-picker">
    {title && <div className="file-picker-title">{title}</div>}
    <div className="file-picker-row">
      <button type="button" disabled={disabled} onClick={() => input.current?.click()}><EditorIcon name="file"/>{action}</button>
      <span className="file-picker-name" aria-live="polite">{name || (attached ? 'Файл прикреплён' : 'Файл не выбран')}</span>
    </div>
    {hint && <small>{hint}</small>}
    <input ref={input} hidden type="file" accept={accept} aria-label={title || action} disabled={disabled}
      onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) { setName(file.name); onFile(file); }
      }}/>
  </div>;
}

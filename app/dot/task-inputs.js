'use client';
export default function TaskInputs({ template, values, onChange }) {
  return <section>{(template?.fields || []).map(f => <label key={f.key}>{f.label}{f.required ? ' *' : ''}
    {f.key === 'additional_prompt' ? <textarea rows={4} placeholder='Необязательно. Уточните пожелания для этого запуска' value={values[f.key] || ''} onChange={e => onChange({...values,[f.key]:e.target.value})}/> : f.type === 'select' ? <select value={values[f.key] || ''} onChange={e => onChange({...values,[f.key]:e.target.value})}><option value="">Выберите</option>{f.options.map(x => <option key={x}>{x}</option>)}</select>
      : <input type={f.type === 'number' ? 'number' : f.type === 'url' ? 'url' : 'text'} value={values[f.key] ?? ''} onChange={e => onChange({...values,[f.key]:e.target.value})} />}</label>)}</section>;
}

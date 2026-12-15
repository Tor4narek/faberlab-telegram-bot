import { formatted } from './dot.mjs';
export function clientCard(row) {
 const output=formatted(row), result=row.result;
 const state=row.status==='done'&&row.external_id?'Отправлено':row.status==='unknown'?'Проверьте отправку':'Черновик';
 return [
  'Компания · '+result.company_name,
  'Сайт · '+result.website,
  'Статус · '+state,
  '',
  'Краткий анализ',
  result.analysis.length>700?result.analysis.slice(0,700)+'…':result.analysis,
  '',
  'Почта · '+(row.settings.recipient||result.contact_email||'не найдена'),
  '',
  'Тема · '+output.subject,
  '',
  output.body,
 ].join('\n');
}
export function textChunks(text, limit=4000) {
 const chunks=[];
 while(text.length>limit){
  let end=text.lastIndexOf('\n',limit);
  if(end<limit/2) end=limit;
  if(end>0&&/[\uD800-\uDBFF]/.test(text[end-1])) end--;
  chunks.push(text.slice(0,end));
  text=text.slice(end).replace(/^\n/,'');
 }
 if(text) chunks.push(text);
 return chunks;
}

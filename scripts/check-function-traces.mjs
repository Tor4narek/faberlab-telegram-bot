import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root=resolve('.next/server');
function traces(dir) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const file=join(dir,entry.name);
    return entry.isDirectory()?traces(file):file.endsWith('.nft.json')?[file]:[];
  });
}
const files=traces(root);
assert.ok(files.length,'Сначала выполните next build');
let total=0;
for(const trace of files) {
  const name=relative(root,trace).replaceAll('\\','/');
  const entries=JSON.parse(readFileSync(trace,'utf8')).files.map(file=>resolve(dirname(trace),file));
  const chromium=entries.some(file=>file.replaceAll('\\','/').includes('/@sparticuz/chromium/bin/chromium.br'));
  const noCover=/^app\/api\/workspace\/(auth\/|blob\/|cron\/|file\/|partner\/)/.test(name);
  const cover=/^app\/(?:\.well-known\/workflow\/v1\/flow\/|api\/(?:\[\.\.\.path\]\/|dot\/|render-smoke\/|workspace\/v1\/))/.test(name);
  if(noCover)assert.equal(chromium,false,'Chromium в функции без обложек: '+name);
  if(cover)assert.equal(chromium,true,'Нет Chromium в функции обложек: '+name);
  for(const file of entries)if(existsSync(file))total+=statSync(file).size;
}
console.log('Проверено трассировок: '+files.length+'. Сумма размеров файлов по трассировкам: '+Math.round(total/1048576)+' МБ.');

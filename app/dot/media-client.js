'use client';
const extensions={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',heic:'image/heic',heif:'image/heif',
  mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm',mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',flac:'audio/flac',pdf:'application/pdf',txt:'text/plain'};
export function mediaType(file){
  const detected=extensions[file.name.split('.').at(-1)?.toLowerCase()];
  return file.type&&file.type!=='application/octet-stream'?file.type:detected||'application/octet-stream';
}
async function json(url,body,signal){
  const r=await fetch('/api/workspace/v1/'+url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Ошибка загрузки');return data;
}
let capabilities;
export async function uploadMedia(file,{signal,onProgress=()=>{},originalId}={}) {
  const ext=file.name.split('.').at(-1)?.toLowerCase(),mime=mediaType(file);
  if(file.size>2_000_000_000)throw Error('Максимальный размер файла 2 ГБ');
  capabilities||=json('media/capabilities').catch(()=>({directUpload:false}));
  const config=await capabilities;
  if(config.localUpload){
    const id=crypto.randomUUID(),safeName=('file.'+(ext||'bin')).replace(/[^a-zA-Z0-9_.-]/g,'');
    const query=new URLSearchParams({path:'workspace/'+id+'/'+safeName,name:file.name,...(originalId?{originalId}:{})});
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('PUT','/api/workspace/local-media?'+query);
      xhr.setRequestHeader('Content-Type',mime);
      xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(e.loaded/e.total*100));};
      xhr.onload=()=>{try{const data=JSON.parse(xhr.responseText);xhr.status>=200&&xhr.status<300?resolve(data):reject(Error(data.error||'Ошибка загрузки'));}catch(e){reject(e);}};
      xhr.onerror=()=>reject(Error('Ошибка загрузки'));
      xhr.onabort=()=>reject(Error('Загрузка отменена'));
      if(signal?.aborted){reject(Error('Загрузка отменена'));return;}
      const abort=()=>xhr.abort();signal?.addEventListener('abort',abort,{once:true});
      xhr.onloadend=()=>signal?.removeEventListener('abort',abort);
      xhr.send(file);
    });
  }
  if(config.directUpload){
    const {upload}=await import('@vercel/blob/client');
    const id=crypto.randomUUID(),safeName=('file.'+(ext||'bin')).replace(/[^a-zA-Z0-9_.-]/g,'');
    const pathname='workspace/'+id+'/'+safeName;
    await upload(pathname,file,{access:'private',handleUploadUrl:'/api/workspace/blob',multipart:file.size>8_000_000,
      contentType:mime,abortSignal:signal,clientPayload:JSON.stringify({name:file.name,mime,size:file.size,originalId}),
      onUploadProgress:p=>onProgress(p.percentage)});
    return json('media/complete',{pathname,name:file.name,originalId},signal);
  }
  if(file.size>3_000_000||!['image/png','image/jpeg','image/webp'].includes(mime))
    throw Error('Для этого файла подключите приватное хранилище Vercel Blob');
  const form=new FormData();form.set('file',file);
  const r=await fetch('/api/workspace/v1/media',{method:'POST',body:form,signal});
  const data=await r.json();if(!r.ok)throw Error(data.error||'Ошибка загрузки');onProgress(100);return data;
}
export async function prepareImage(file,options) {
  if(!/\.(heic|heif)$/i.test(file.name)&&!/^image\/hei[cf]$/i.test(file.type))return {file};
  const original=await uploadMedia(file,options);
  const {default:convert}=await import('heic2any');
  const result=await convert({blob:file,toType:'image/png',multiple:false});
  const blob=Array.isArray(result)?result[0]:result;
  return {file:new File([blob],file.name.replace(/\.hei[cf]$/i,'.png'),{type:'image/png'}),originalId:original.id};
}
export async function audioInfo(file) {
  try{
    const {parseBlob}=await import('music-metadata');const m=await parseBlob(file);
    const picture=m.common.picture?.[0];
    return {title:m.common.title||'',artist:m.common.artist||'',album:m.common.album||'',
      picture:picture&&picture.data.length<=2_000_000?new File([picture.data],'cover.'+(picture.format==='image/png'?'png':'jpg'),{type:picture.format||'image/jpeg'}):null};
  }catch{return {};}
}
export function removeBackground(blob) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./background-worker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{worker.terminate();data.error?reject(Error(data.error)):resolve(data.blob);};
    worker.onerror=e=>{worker.terminate();reject(Error(e.message||'Ошибка обработки'));};
    worker.postMessage(blob);
  });
}
export async function videoAsAnimation(blob) {
  if(blob.size>250_000_000)throw Error('Для конвертации файлов больше 250 МБ нужен фоновый обработчик видео');
  return new Promise((resolve,reject)=>{
    const worker=new Worker('/workspace/video-worker.js');
    worker.onmessage=({data})=>{worker.terminate();data.error?reject(Error(data.error)):resolve(data.blob);};
    worker.onerror=e=>{worker.terminate();reject(Error(e.message||'Ошибка преобразования'));};
    worker.postMessage(blob);
  });
}

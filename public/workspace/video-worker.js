importScripts('/workspace/ffmpeg/ffmpeg-core.js');
self.onmessage=async({data:blob})=>{
  try{
    const ffmpeg=await createFFmpegCore({locateFile:name=>'/workspace/ffmpeg/'+name});
    ffmpeg.FS.writeFile('input',new Uint8Array(await blob.arrayBuffer()));
    const code=ffmpeg.exec('-i','input','-an','-c:v','libx264','-pix_fmt','yuv420p','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-movflags','+faststart','output.mp4');
    if(code!==0)throw Error('Не удалось преобразовать видео');
    const bytes=ffmpeg.FS.readFile('output.mp4');
    self.postMessage({blob:new Blob([bytes],{type:'video/mp4'})});
  }catch(e){self.postMessage({error:e.message||'Ошибка преобразования'});}
};

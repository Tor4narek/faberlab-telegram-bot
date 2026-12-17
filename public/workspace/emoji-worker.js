importScripts('/workspace/ffmpeg/ffmpeg-core.js');
self.onmessage=async({data:blob})=>{
  try{
    const ffmpeg=await createFFmpegCore({locateFile:name=>'/workspace/ffmpeg/'+name});
    ffmpeg.FS.writeFile('input',new Uint8Array(await blob.arrayBuffer()));
    const filter='scale=100:100:force_original_aspect_ratio=decrease,pad=100:100:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1';
    for(const crf of ['38','48','56']){
      const code=ffmpeg.exec('-y','-i','input','-t','3','-r','25','-an','-vf',filter,'-c:v','libvpx-vp9','-pix_fmt','yuv420p','-b:v','0','-crf',crf,'-deadline','good','-cpu-used','5','output.webm');
      if(code!==0)throw Error('Не удалось преобразовать видео');
      const bytes=ffmpeg.FS.readFile('output.webm');
      if(bytes.length<=256000){self.postMessage({blob:new Blob([bytes],{type:'video/webm'})});return;}
    }
    throw Error('Видео не помещается в лимит 256 КБ');
  }catch(e){self.postMessage({error:e.message||'Ошибка преобразования'});}
};

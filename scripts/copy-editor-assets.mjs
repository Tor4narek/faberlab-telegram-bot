import { mkdir, copyFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root=new URL('../',import.meta.url);
for(const [folder,source,files] of [
  ['ort','node_modules/onnxruntime-web/dist/',['ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']],
  ['ffmpeg','node_modules/@ffmpeg/core/dist/umd/',['ffmpeg-core.js','ffmpeg-core.wasm']]
]){
  const dest=new URL('public/workspace/'+folder+'/',root);await mkdir(dest,{recursive:true});
  for(const name of files)await copyFile(fileURLToPath(new URL(source+name,root)),fileURLToPath(new URL(name,dest)));
}

await cp(new URL('cover/',root),new URL('public/workspace/cover-templates/',root),{recursive:true});

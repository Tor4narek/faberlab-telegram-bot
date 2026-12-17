import * as ort from 'onnxruntime-web/wasm';
// U²-Net small, distributed under Apache-2.0. All pixels stay in the browser.
ort.env.wasm.wasmPaths='/workspace/ort/';
ort.env.wasm.numThreads=1;
self.onmessage=async({data:blob})=>{
  try{
    const image=await createImageBitmap(blob),size=320;
    const small=new OffscreenCanvas(size,size),ctx=small.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,size,size);
    const rgba=ctx.getImageData(0,0,size,size).data,plane=size*size,input=new Float32Array(plane*3);
    let max=1;for(let i=0;i<rgba.length;i+=4)max=Math.max(max,rgba[i],rgba[i+1],rgba[i+2]);
    const mean=[.485,.456,.406],std=[.229,.224,.225];
    for(let i=0;i<plane;i++)for(let c=0;c<3;c++)input[c*plane+i]=(rgba[4*i+c]/max-mean[c])/std[c];
    const model=await ort.InferenceSession.create('/workspace/u2netp.onnx',{executionProviders:['wasm']});
    const result=await model.run({[model.inputNames[0]]:new ort.Tensor('float32',input,[1,3,size,size])});
    const mask=result[model.outputNames[0]].data;
    let lo=Infinity,hi=-Infinity;for(const x of mask){lo=Math.min(lo,x);hi=Math.max(hi,x);}
    const pixels=ctx.createImageData(size,size);
    for(let i=0;i<plane;i++){pixels.data[4*i]=255;pixels.data[4*i+1]=255;pixels.data[4*i+2]=255;pixels.data[4*i+3]=255*(mask[i]-lo)/(hi-lo||1);}
    ctx.putImageData(pixels,0,0);
    const out=new OffscreenCanvas(image.width,image.height),o=out.getContext('2d');o.drawImage(image,0,0);
    o.globalCompositeOperation='destination-in';o.drawImage(small,0,0,image.width,image.height);
    image.close();await model.release();self.postMessage({blob:await out.convertToBlob({type:'image/png'})});
  }catch(e){self.postMessage({error:e.message||'Не удалось удалить фон'});}
};

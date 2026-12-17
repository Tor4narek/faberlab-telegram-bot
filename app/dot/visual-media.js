'use client';
import { useState } from 'react';

export default function VisualMedia({src, type, filename, className, alt='', onClick}) {
  const [fallback,setFallback]=useState(false),[failed,setFailed]=useState(false);
  const isImage=type==='photo'||(type==='animation'&&(/\.gif$/i.test(filename||'')||fallback));
  if(failed)return <div className="media-load-error" role="status">Не удалось открыть медиа</div>;
  if(isImage)return <img src={src} alt={alt} className={className} onClick={onClick} onError={()=>setFailed(true)}/>;
  return <video src={src} className={className} controls={type==='video'} playsInline
    autoPlay={type==='animation'} muted={type==='animation'} loop={type==='animation'}
    onError={()=>type==='animation'?setFallback(true):setFailed(true)}/>;
}

const params = new URLSearchParams(location.search);
const heading = document.getElementById('cover-title');
const sticker = document.getElementById('tool-name');
const image = document.getElementById('tool-screenshot');
const placeholder = document.getElementById('placeholder');

function fitTitle(){
  heading.style.fontSize='';
  let size=parseFloat(getComputedStyle(heading).fontSize);
  while(heading.scrollHeight>heading.clientHeight&&size>48){
    size-=2;
    heading.style.fontSize=size+'px';
  }
}
function setText(element,text){
  if(element.textContent!==text)element.textContent=text;
}
function setFrame({x=50,y=0,zoom=1}={}){
  const position=x+'% '+y+'%';
  image.style.objectPosition=position;
  image.style.transformOrigin=position;
  image.style.transform='scale('+zoom+')';
}
function setImage(src){
  if(!src){
    image.removeAttribute('src');image.hidden=true;placeholder.hidden=false;
  } else if(image.getAttribute('src')!==src)image.setAttribute('src',src);
}
image.addEventListener('load',()=>{placeholder.hidden=true;image.hidden=false;});
image.addEventListener('error',()=>{placeholder.hidden=false;image.hidden=true;});

window.faberCover={
  setTitle(value){setText(heading,value);fitTitle();},
  setTool(value){setText(sticker,value);},
  setImage,setFrame,fitTitle
};
window.faberCover.setTitle(params.get('title')?.trim()||heading.textContent);
if(params.has('tool'))window.faberCover.setTool(params.get('tool').trim());
document.fonts.ready.then(fitTitle);

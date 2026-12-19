export const coverTemplates = [
  {id:'faber-technology', label:'Faber Lab · скриншот', page:'index.html', width:1200, height:1000}
];

export const defaultCoverTemplate = coverTemplates[0];
export const coverTemplateById = id => coverTemplates.find(template=>template.id===id);
export const defaultCoverFrame = {x:50,y:0,zoom:1};

export function coverFrame(value){
  const number=(input,fallback,min,max)=>typeof input==='number'&&Number.isFinite(input)
    ? Math.max(min,Math.min(max,input)) : fallback;
  return {x:number(value?.x,50,0,100),y:number(value?.y,0,0,100),zoom:number(value?.zoom,1,1,3)};
}

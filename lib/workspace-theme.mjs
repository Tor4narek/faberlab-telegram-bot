export function telegramThemeFromHash(hash=''){
  const params=new URLSearchParams(hash.replace(/^#/,''));
  if(!params.has('tgWebAppData'))return null;
  const scheme=params.get('tgWebAppColorScheme');
  if(scheme==='light'||scheme==='dark')return scheme;
  try{
    const color=JSON.parse(params.get('tgWebAppThemeParams')||'{}').bg_color;
    if(/^#[0-9a-f]{6}$/i.test(color||'')){
      const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
      return rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>=150?'light':'dark';
    }
  }catch{}
  return 'dark';
}
export function workspaceTheme(mode,telegramScheme){
  if(mode==='light'||mode==='dark')return mode;
  return telegramScheme==='light'?'light':'dark';
}

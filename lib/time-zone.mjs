export function canonicalTimeZone(zone) {
  if(typeof zone!=='string'||!zone.trim()||zone.length>100)throw Error('Укажите часовой пояс');
  try {return new Intl.DateTimeFormat('ru-RU',{timeZone:zone.trim()}).resolvedOptions().timeZone;}
  catch {throw Error('Часовой пояс не найден. Укажите название, например Europe/Moscow.');}
}
export function zonedDateTime(value,zone) {
  zone=canonicalTimeZone(zone);
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if(!m)throw Error('Укажите дату и время');
  const target=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
  const date=new Date(target);
  if(date.getUTCFullYear()!==+m[1]||date.getUTCMonth()!==+m[2]-1||date.getUTCDate()!==+m[3]||
    date.getUTCHours()!==+m[4]||date.getUTCMinutes()!==+m[5])throw Error('Укажите существующую дату и время');
  const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const wall=t=>{const parts=Object.fromEntries(formatter.formatToParts(t).map(p=>[p.type,p.value]));
    return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);};
  let guess=target;for(let i=0;i<4;i++)guess+=target-wall(guess);
  if(wall(guess)!==target)throw Error('Такого времени нет в выбранном часовом поясе');
  for(const delta of [-7200000,-3600000,-1800000,1800000,3600000,7200000])
    if(wall(guess+delta)===target)throw Error('Это время встречается дважды при переводе часов. Выберите другое время.');
  return new Date(guess).toISOString();
}
export function localDateTime(date=new Date(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}

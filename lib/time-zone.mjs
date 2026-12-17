export function zonedDateTime(value,zone) {
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if(!m)throw Error('Укажите дату и время');
  const target=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
  const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const wall=t=>{const parts=Object.fromEntries(formatter.formatToParts(t).map(p=>[p.type,p.value]));
    return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);};
  let guess=target;for(let i=0;i<4;i++)guess+=target-wall(guess);
  if(wall(guess)!==target)throw Error('Такого времени нет в выбранном часовом поясе');
  return new Date(guess).toISOString();
}
export function localDateTime(date=new Date(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}

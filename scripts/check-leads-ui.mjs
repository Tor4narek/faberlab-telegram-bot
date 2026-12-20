import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const id='11111111-1111-4111-8111-111111111111',cid='22222222-2222-4222-8222-222222222222',mid='33333333-3333-4333-8333-333333333333';
const lead={id,domain:'furniture.example',website:'https://furniture.example/',name:'Мебель',summary:'Диваны',fit:'Каталог тканей',proposal:'Превью',status:'new',owner:'Редактор',next_type:'review',next_date:'2026-12-15',revision:1,blocked:false,has_contact:true};
const contact={id:cid,email:'partners@furniture.example',source_url:'https://furniture.example/contacts',verified:false,blocked:false};
const message={id:mid,contact_id:cid,subject:'Выбор ткани',body:'Добрый день!',status:'draft',revision:1};
const profile={document:{name:'Faber Lab',website:'https://faberlab.tech/',services:'Сайты',segments:'Мебель',signals:'Выбор ткани',timezone:'Europe/Moscow'},revision:1,mail:{configured:true,from:'team@faberlab.tech'}};
let sends=0,tasks=0;
await page.route('**/api/**',async route=>{
 const req=route.request(),path=new URL(req.url()).pathname,body=req.method()==='POST'?req.postDataJSON():null;
 const reply=(data,status=200)=>route.fulfill({status,json:data});
 if(path==='/api/dot/me')return reply({role:'editor'});
 if(path.startsWith('/api/dot/'))return reply({rows:[]});
 const root='/api/workspace/leads';
 if(path===root)return reply({today:'2026-12-15',rows:[lead]});
 if(path===root+'/profile')return reply(profile);
 if(path===root+'/matches')return reply({rows:[]});
 if(path===root+'/task'){tasks++;assert.equal(body.segment,'Мебель');return reply({id:'task'});}
 if(path===root+'/'+id)return reply({lead,contacts:[contact],messages:[message],research:[{id:'r',task_id:'t',checked_at:'2026-12-15',document:{observations:[{fact:'Фото не меняется',url:'https://furniture.example/sofa',checked_at:'2026-12-15'}]}}],events:[]});
 if(path===root+'/'+id+'/contact'){Object.assign(contact,body);return reply(contact);}
 if(path===root+'/'+id+'/message'){Object.assign(message,body,{revision:2});return reply(message);}
 if(path===root+'/'+id+'/send'){sends++;message.status='sent';message.sender='team@faberlab.tech';message.recipient=contact.email;return reply({ok:true});}
 return reply({error:'Unexpected '+path},404);
});
try{
 await page.goto((process.env.LEADS_TEST_URL||'http://localhost:3124')+'/dot?workspace=leads');
 await page.getByRole('button',{name:'Мебель',exact:true}).waitFor();
 if(process.env.LEADS_SCREENSHOT)await page.screenshot({path:process.env.LEADS_SCREENSHOT});
 await page.getByRole('button',{name:'Мебель',exact:true}).click();
 await page.getByText('Фото не меняется').waitFor();
 await page.getByRole('button',{name:'Изменить',exact:true}).click();
 await page.getByLabel('Сверил адрес с источником').check();
 await page.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByRole('tab',{name:'Письмо'}).click();
 await page.getByLabel('Тема',{exact:true}).fill('Превью ткани');
 await page.getByRole('button',{name:'Сохранить черновик'}).click();
 await page.getByRole('button',{name:'Проверить и отправить'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Отправить',exact:true}).click();
 await page.getByText(/Принято почтовым сервером/).waitFor();
 assert.equal(sends,1);
 await page.getByRole('button',{name:'К лидам'}).click();
 await page.getByRole('button',{name:'+ Найти клиентов'}).click();
 await page.getByLabel('Кого ищем').fill('Мебель');
 await page.getByLabel('Что проверить на сайте').fill('Выбор ткани');
 await page.getByRole('button',{name:'Поставить задачу'}).click();
 await page.getByRole('dialog',{name:'Передать задачу Dot'}).waitFor();
 await page.getByRole('button',{name:'Закрыть',exact:true}).click();
 assert.equal(tasks,1);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Мебель',exact:true}).click();
 await page.getByText('Фото не меняется').waitFor();
 assert.deepEqual(errors,[]);
 console.log('Лиды · интерфейс проверен');
}finally{await browser.close();}

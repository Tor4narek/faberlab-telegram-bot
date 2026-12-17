import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { catalog } from '../lib/post-blocks.mjs';

const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
const rows=new Map(),errors=[];let conflictNext=false,publishes=0;
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname,reply=(json,status=200)=>route.fulfill({json,status});
  if(path==='/api/dot/me')return reply({role:'editor'});
  if(path.startsWith('/api/dot/'))return reply({rows:[]});
  if(path.endsWith('/auth/config'))return reply({telegramLogin:false});
  if(path.endsWith('/access'))return reply({error:'Нет доступа'},403);
  if(path.endsWith('/destinations'))return reply({rows:[{id:'telegram:-1001',label:'Тест',platform:'telegram'}]});
  if(path.endsWith('/media/capabilities'))return reply({directUpload:false});
  if(path.endsWith('/emoji'))return reply({rows:[],canManage:false});
  if(path.endsWith('/posts')&&req.method()==='GET')return reply({rows:[...rows.values()],next:null});
  if(path.endsWith('/posts')&&req.method()==='POST'){
    const id=crypto.randomUUID(),row={id,revision:1,document:req.postDataJSON().document,origin:'manual',updated_at:new Date().toISOString()};
    rows.set(id,row);return reply({row},201);
  }
  const id=/\/posts\/([^/]+)/.exec(path)?.[1],row=rows.get(id);
  if(path.endsWith('/preview')&&row)return reply({revision:row.revision,target:'telegram:-1001',planHash:'test',plan:{method:'sendRichMessage',text:'',errors:[],warnings:[]},deliveries:[]});
  if(path.endsWith('/publish')){publishes++;return reply({delivery_id:'delivery-1'});}
  if(path.includes('/deliveries/'))return reply({row:{id:'delivery-1',target:'telegram:-1001',status:'sent',external_id:'42'}});
  if(row&&req.method()==='PATCH'){
    if(conflictNext){conflictNext=false;row.revision++;row.document={...row.document,markdown:'Серверная версия'};return reply({error:'Пост изменился'},409);}
    row.document=req.postDataJSON().document;row.revision++;return reply({row});
  }
  if(row&&req.method()==='GET')return reply({row});
  return reply({});
});
try{
  await page.goto(process.env.TEST_URL||'http://localhost:3210/dot');
  await page.getByRole('navigation',{name:'Разделы Workspace'}).getByRole('button',{name:/Посты/}).click();
  const editor=page.locator('[contenteditable="true"]').first();await editor.waitFor({timeout:60000});
  await editor.fill('Тестовый пост');await editor.press('End');await editor.press('Enter');
  await page.getByRole('button',{name:/Блоки/}).click();
  const picker=page.getByRole('dialog',{name:'Добавить блок'});
  const command=label=>picker.getByRole('button',{name:new RegExp(label+'$')});
  for(const entry of catalog)assert.ok(await command(entry.label).count(),entry.key);
  await command('Таблица').click();
  await page.getByRole('textbox',{name:'Ячейка 2-2'}).fill('Ячейка');
  await page.getByRole('button',{name:'＋ Строка'}).click();
  await page.getByRole('button',{name:/Блоки/}).click();await command('Сворачиваемый блок').click();
  await page.getByRole('textbox',{name:'Текст',exact:true}).last().fill('Вложенный текст');
  await page.getByRole('button',{name:'Markdown',exact:true}).click();
  assert.match(await page.getByLabel('Markdown',{exact:true}).inputValue(),/Вложенный текст/);
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  conflictNext=true;await page.getByLabel('Markdown',{exact:true}).fill('**Новая версия**');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Пост изменил другой редактор').waitFor();
  await page.getByRole('button',{name:'Сохранить мой текст поверх'}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Визуально',exact:true}).click();
  await page.getByRole('button',{name:/Настройки поста/}).click();
  await page.getByLabel('Канал',{exact:true}).selectOption('telegram:-1001');
  await page.getByRole('button',{name:'Закрыть панель'}).click();
  await page.getByRole('button',{name:'Вид в Telegram',exact:true}).click();
  for(const profile of ['desktop','android','apple']){
    await page.getByLabel('Устройство Telegram').selectOption(profile);await page.locator('.post-preview').screenshot();
  }
  await page.getByRole('button',{name:'Публикация',exact:true}).click();
  await page.getByRole('button',{name:'Подтвердить публикацию'}).click();
  await page.getByText('Опубликовано',{exact:true}).first().waitFor();assert.equal(publishes,1);
  assert.match([...rows.values()][0].document.markdown,/Новая версия/);assert.deepEqual(errors,[]);
  console.log('Каталог, вложенные блоки, Markdown, конфликт, предпросмотр и публикация проверены');
}catch(e){await page.screenshot({path:'workspace-editor-failure.png',fullPage:true});console.error((await page.locator('body').innerText()).slice(0,3000),errors);throw e;}
finally{await browser.close();}

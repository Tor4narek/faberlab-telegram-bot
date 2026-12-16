import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { emptyDocument } from '../lib/post-document.mjs';
const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
let row=null, publishes=0, conflictNext=false, created=0;
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async route=>{
  const req=route.request(), url=new URL(req.url()), path=url.pathname;
  const reply=body=>route.fulfill({json:body});
  if(path==='/api/dot/me')return reply({role:'editor'});
  if(path.startsWith('/api/dot/'))return reply({rows:[]});
  if(path.endsWith('/publication-settings'))return reply({testChannel:'',testedAt:null,richEnabled:false});
  if(path.endsWith('/destinations'))return reply({rows:[{id:'telegram:-1001',label:'Тест',platform:'telegram'}]});
  if(path.endsWith('/posts')&&req.method()==='GET')return reply({rows:row?[{...row,published:!!publishes}]:[],next:null});
  if(path.endsWith('/posts')&&req.method()==='POST'){
    created++;row={id:created===1?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222',revision:1,document:req.postDataJSON().document,origin:'manual',updated_at:new Date().toISOString()};
    return reply({row});
  }
  if(path.endsWith('/preview'))return reply({revision:row.revision,target:'telegram:-1001',planHash:'test',plan:{method:'sendMessage',text:row.document.markdown,errors:[],warnings:[]}});
  if(path.endsWith('/publish')){publishes++;return reply({delivery_id:'delivery-1'});}
  if(path.includes('/deliveries/'))return reply({row:{id:'delivery-1',target:'telegram:-1001',status:'sent',external_id:'42'}});
  if(path.includes('/posts/')&&req.method()==='PATCH'){
    if(conflictNext){conflictNext=false;row={...row,revision:row.revision+1,document:{...row.document,markdown:'Серверная версия'}};
      return route.fulfill({status:409,json:{error:'Пост изменился'}});}
    const b=req.postDataJSON();row={...row,revision:row.revision+1,document:b.document};return reply({row});
  }
  if(path.includes('/posts/')&&req.method()==='GET')return reply({row});
  return reply({});
});
try {
  await page.goto(process.env.TEST_URL||'http://localhost:3210/dot');
  await page.getByRole('navigation',{name:'Разделы Workspace'}).getByRole('button',{name:/Посты/}).click();
  await page.getByRole('button',{name:'＋ Новый пост'}).click();
  const editable=page.locator('[contenteditable="true"]').first();
  await editable.waitFor({timeout:60000});
  await editable.fill('Тестовый пост');
  await page.getByRole('button',{name:'Markdown',exact:true}).click();
  assert.match(await page.getByLabel('Markdown',{exact:true}).inputValue(),/Тестовый пост/);
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  conflictNext=true;
  await page.getByLabel('Markdown',{exact:true}).fill('**Тестовый пост 😀**\n\n[Демо](https://example.com)\n\n| A | B |\n|---|---|\n| 1 | 2 |');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Пост изменил другой редактор').waitFor();
  await page.getByRole('button',{name:'Сохранить мой текст поверх'}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  await page.getByRole('button',{name:'⚙ Настройки поста'}).click();
  await page.getByLabel('Канал',{exact:true}).selectOption('telegram:-1001');
  await page.getByRole('button',{name:'Закрыть панель'}).click();
  await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();
  for(const profile of ['desktop','android','apple']){
    await page.getByLabel('Устройство Telegram').selectOption(profile);
    await page.locator('.tg-table').waitFor();
    await page.locator('.post-preview').getByRole('button',{name:/Светлая|Тёмная/}).click();
    await page.locator('.post-preview').screenshot();
  }
  await page.getByRole('button',{name:'Проверить и опубликовать'}).click();
  await page.getByRole('button',{name:'Подтвердить публикацию'}).click();
  await page.getByText('Опубликовано',{exact:true}).first().waitFor();
  assert.equal(publishes,1);assert.match(row.document.markdown,/Тестовый пост/);
  await page.getByRole('button',{name:'Создать копию'}).click();
  await page.getByRole('button',{name:'Проверить и опубликовать'}).waitFor();
  assert.equal(created,2);
  assert.deepEqual(errors,[]);
  console.log('MDXEditor, Markdown, preview, autosave and publication UI passed');
} catch(e) { await page.screenshot({path:'workspace-editor-failure.png',fullPage:true}); console.error((await page.locator('body').innerText()).slice(0,4000),errors); throw e; } finally {await browser.close();}

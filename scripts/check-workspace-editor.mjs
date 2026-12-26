import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog, createBlock, exportMarkdown } from '../lib/post-blocks.mjs';
import { compileDocument, emptyDocument } from '../lib/post-document.mjs';

const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1600,height:1000}});
const rows=new Map(),errors=[];let conflictNext=false,publishes=0,validatePreview=false,scheduleRequests=[];
let manageAccess=false,taskInput=null,removalRequests=0;
const templates=new Map();
const destinations=[{id:'telegram:-1001',label:'Тест',platform:'telegram'}];
const screenshots=process.env.LAYOUT_SCREENSHOTS;
if(screenshots)await mkdir(screenshots,{recursive:true});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=','base64');
const videoIds=new Set();
// Use a decodable video for preview tests; an image response triggers the media error fallback.
const videoBytes=Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIKEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEcTbuMU6uEHFO7a1OsggH07AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjEuMS4xMDBXQYxMYXZmNjEuMS4xMDBEiYhAcsAAAAAAABZUrmvBrgEAAAAAAAA414EBc8WIRkJyt/a9HvmcgQAitZyDdW5kiIEAhoVWX1ZQOYOBASPjg4QF9eEA4ImwgSC6gSCagQISVMNn/nNzn2PAgGfImUWjh0VOQ09ERVJEh4xMYXZmNjEuMS4xMDBzc9ljwItjxYhGQnK39r0e+WfIpEWjh0VOQ09ERVJEh5dMYXZjNjEuMy4xMDAgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuMzAwMDAwMDAwAB9DtnXQ54EAo6GBAACAgkmDQgAB8AH2ADgkHBhKAAAwYAAAEN///VkVgACjk4EAZACGAECSnABQAAADIAAAQ0Cjk4EAyACGAECSnABO4AADIAAAQ0AcU7trkbuPs4EAt4r3gQHxggGf8IED','base64');
const markdown=()=>page.getByLabel('Markdown',{exact:true});
await page.context().grantPermissions(['clipboard-read','clipboard-write']);
async function readMarkdown(){
  await markdown().click();await markdown().press('Control+a');await markdown().press('Control+c');
  return page.evaluate(()=>navigator.clipboard.readText());
}
async function fillMarkdown(text){
  await markdown().click();await markdown().press('Control+a');await page.keyboard.insertText(text);
}
page.on('pageerror',e=>errors.push(e.message));
await page.route('https://www.openstreetmap.org/**',route=>route.fulfill({body:'Карта',contentType:'text/plain'}));
await page.route('https://tile.openstreetmap.org/**',route=>route.fulfill({body:png,contentType:'image/png'}));
await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname,reply=(json,status=200)=>route.fulfill({json,status});
  if(path==='/api/workspace/leads')return reply({today:'2026-12-15',rows:[],currentOwner:'Редактор'});
  if(path==='/api/dot/me')return reply({role:'editor'});
  if(path==='/api/dot/tasks'&&req.method()==='POST'){
    taskInput=req.postDataJSON();return reply({id:crypto.randomUUID()});
  }
  if(path.endsWith('/post-templates')&&req.method()==='GET')return reply({rows:[...templates.values()],canManage:true});
  if(path.endsWith('/post-templates')&&req.method()==='POST'){
    const {name,document}=req.postDataJSON();
    const row={id:crypto.randomUUID(),name,document:{...document,target:'',variants:{}}};
    templates.set(row.id,row);return reply({row},201);
  }
  if(path.includes('/post-templates/')&&req.method()==='PATCH'){
    const id=path.split('/').at(-1),{name,document}=req.postDataJSON();
    const row={id,name,document:{...document,target:'',variants:{}}};
    templates.set(id,row);return reply({row});
  }
  if(path==='/api/dot/settings')return reply({telegram:{configured:true},mail:{},threads:{}});
  if(path.startsWith('/api/dot/'))return reply({rows:[]});
  if(path.endsWith('/auth/config'))return reply({telegramLogin:false});
  if(path.endsWith('/access')){
    if(!manageAccess)return reply({error:'Нет доступа'},403);
    if(req.method()==='POST'&&req.postDataJSON().channel)
      destinations.push({id:'telegram:-1002',label:'Новый канал',platform:'telegram'});
    return reply({channels:destinations.map(d=>({id:d.id.slice(9),label:d.label})),members:[],
      discovered:destinations.length===1?[{id:'-1002',title:'Новый канал'}]:[]});
  }
  if(path.endsWith('/destinations'))return reply({rows:destinations});
  if(path.endsWith('/publication-settings'))return reply({testChannel:'',testedAt:null,richEnabled:false});
  if(path.endsWith('/cover')&&req.method()==='POST'){
    const {assetId}=req.postDataJSON();
    return reply({id:crypto.randomUUID(),screenshotId:assetId});
  }
  if(path.endsWith('/media/capabilities'))return reply({directUpload:false});
  if(path.endsWith('/media')&&req.method()==='POST')return reply({id:crypto.randomUUID()},201);
  if(videoIds.has(path.split('/').at(-1))&&req.method()==='GET')return route.fulfill({body:videoBytes,contentType:'video/webm'});
  if(/\/media\/[\da-f-]+$/.test(path)&&req.method()==='GET')return route.fulfill({body:png,contentType:'image/png'});
  if(path.endsWith('/emoji'))return reply({rows:[],canManage:false});
  if(path.endsWith('/posts')&&req.method()==='GET')return reply({rows:[...rows.values()],next:null});
  if(path.endsWith('/posts')&&req.method()==='POST'){
    const id=crypto.randomUUID(),row={id,revision:1,document:req.postDataJSON().document,origin:'manual',updated_at:new Date().toISOString()};
    rows.set(id,row);return reply({row},201);
  }
  const id=/\/posts\/([^/]+)/.exec(path)?.[1],row=rows.get(id);
  if(path.endsWith('/preview')&&row&&validatePreview){
    const target=req.postDataJSON().target;
    return reply({revision:row.revision,target,planHash:'test',plan:compileDocument(row.document,target),deliveries:[]});
  }
  if(path.endsWith('/preview')&&row)return reply({revision:row.revision,target:'telegram:-1001',planHash:'test',
    plan:{method:'sendRichMessage',blocks:[{type:'paragraph',text:{type:'bold',text:'Текст сохранённой версии'}}],
      buttons:[],errors:[],warnings:[]},deliveries:[]});
  if(path.endsWith('/publish')){publishes++;return reply({delivery_id:'delivery-1'});}
  if(row&&path.includes('/schedule')&&req.method()==='POST'){
    const body=req.postDataJSON();scheduleRequests.push(body);
    if(body.cancel){row.schedules=[];return reply({ok:true});}
    const schedule={id:'schedule-1',target:body.target,revision:body.revision,run_at:body.runAt,time_zone:body.zone,status:'scheduled'};
    row.schedules=[schedule];return reply({row:schedule});
  }
  if(path.includes('/deliveries/'))return reply({row:{id:'delivery-1',target:'telegram:-1001',status:'sent',external_id:'42'}});
  if(row&&req.method()==='DELETE'){
    removalRequests++;
    if(req.postDataJSON().revision!==row.revision)return reply({error:'Пост изменился'},409);
    rows.delete(id);return reply({ok:true});
  }
  if(row&&req.method()==='PATCH'){
    if(conflictNext){conflictNext=false;row.revision++;row.document={...row.document,markdown:'Серверная версия'};return reply({error:'Пост изменился'},409);}
    row.document=req.postDataJSON().document;row.revision++;return reply({row});
  }
  if(row&&req.method()==='GET')return reply({row});
  return reply({});
});
try{
  await page.goto(process.env.TEST_URL||'http://localhost:3210/dot');
  const navigation=page.getByRole('navigation',{name:'Разделы Workspace'});
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    for(const [menu,heading] of [['Канбан','Канбан'],['Лиды','Лиды'],['Настройки','Настройки']]){
      await navigation.getByRole('button',{name:new RegExp(menu)}).click();
      await page.getByRole('heading',{name:heading,exact:true}).waitFor();
      const bounds=await page.evaluate(()=>({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth}));
      assert.ok(bounds.scrollWidth<=bounds.width+1,menu+' выходит за ширину окна');
    }
  }
  await page.setViewportSize({width:1600,height:1000});
  await navigation.getByRole('button',{name:/Канбан/}).click();
  await page.getByRole('button',{name:/Добавить задачу/}).click();
  await page.getByLabel('Дополнительные пожелания').fill('Найди инструмент для интернет-магазина');
  await page.getByRole('button',{name:'Поставить задачу'}).click();
  await page.getByRole('dialog',{name:'Уведомление Dot'}).waitFor();
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.getByRole('button',{name:/Добавить задачу/}).waitFor();
  const {request_id,...taskBody}=taskInput;
  assert.match(request_id,/^[0-9a-f-]{36}$/i);
  assert.deepEqual(taskBody,{kind:'post',inputs:{additional_prompt:'Найди инструмент для интернет-магазина'}});
  await page.getByRole('navigation',{name:'Разделы Workspace'}).getByRole('button',{name:/Посты/}).click();
  await page.getByRole('heading',{name:'Посты'}).waitFor();
  assert.equal(await page.locator('.block-editor').count(),0,'Список должен открываться первым');
  if(screenshots)await page.screenshot({path:join(screenshots,'posts-list.png')});
  await page.getByRole('button',{name:/Новый пост/}).click();
  const editor=page.locator('[contenteditable="true"]').first();await editor.waitFor({timeout:60000});
  for(const viewport of [{width:1600,height:1000},{width:1024,height:768},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    const toolbar=page.locator('.block-toolbar');
    for(const label of ['Тип блока']){
      const arrow=await page.getByLabel(label,{exact:true}).evaluate(el=>{
        const style=getComputedStyle(el);
        return {appearance:style.appearance, image:style.backgroundImage, padding:parseFloat(style.paddingInlineEnd)};
      });
      assert.equal(arrow.appearance,'none');
      assert.notEqual(arrow.image,'none');
      assert.ok(arrow.padding>=30,'Недостаточно места для стрелки: '+label);
    }

    const dimensions=await toolbar.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,height:el.clientHeight,scrollHeight:el.scrollHeight}));
    assert.ok(dimensions.scrollWidth<=dimensions.width+1,'Горизонтальный скролл панели '+JSON.stringify(viewport));
    assert.ok(dimensions.scrollHeight<=dimensions.height+1,'Вертикальный скролл панели '+JSON.stringify(viewport));
    await page.getByRole('button',{name:/Блоки/}).click();
    const menu=page.getByRole('dialog',{name:'Добавить блок'});
    await menu.waitFor();
    assert.equal(await menu.evaluate(el=>getComputedStyle(el).position),'fixed','Меню должно быть поверх страницы');
    const box=await menu.boundingBox();
    assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,'Меню вне экрана '+JSON.stringify(viewport));
    if(screenshots&&viewport.width!==1024)await page.screenshot({path:join(screenshots,'editor-'+viewport.width+'.png')});
    await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
    const layout=await page.locator('.workspace-editor-main').evaluate(el=>{
      const rect=s=>el.querySelector(s).getBoundingClientRect();
      const head=rect('.post-editor-head'),tools=rect('.post-editor-tools'),bar=rect('.block-toolbar'),canvas=rect('.block-page');
      return {head:head.bottom,toolsTop:tools.top,tools:tools.bottom,barTop:bar.top,bar:bar.bottom,canvas:canvas.top,
        width:el.clientWidth,scrollWidth:el.scrollWidth};
    });
    assert.ok(layout.head<=layout.toolsTop+1&&layout.tools<=layout.barTop+1&&layout.bar<=layout.canvas+1,'Наложение элементов '+JSON.stringify(viewport));
    assert.ok(layout.scrollWidth<=layout.width+1,'Горизонтальный скролл страницы '+JSON.stringify(viewport));
    assert.equal(await page.locator('.block-editor input[type=file]:visible').count(),0,'Нативное поле файла видно');
    if(screenshots&&viewport.width!==1024)await page.screenshot({path:join(screenshots,'canvas-'+viewport.width+'.png')});
    if(viewport.width===390){
      await page.getByRole('button',{name:'Действия с постом'}).click();
      await page.getByRole('dialog',{name:'Действия с постом'}).getByRole('button',{name:'Настройки поста'}).waitFor();
      await page.keyboard.press('Escape');
    }
  }
  await page.setViewportSize({width:1600,height:1000});
  await editor.fill('Проверка форматирования');
  await editor.press('Control+a');
  await page.getByRole('toolbar',{name:'Форматирование выделения'}).waitFor();
  await editor.press('Control+b');
  await page.locator('.block-editor b, .block-editor strong, .block-editor [style*="font-weight"]').filter({hasText:'Проверка форматирования'}).waitFor();
  await editor.click({button:'right'});
  const context=page.getByRole('dialog',{name:'Контекстное меню'});
  await context.waitFor();
  const contextBox=await context.boundingBox();
  assert.ok(contextBox&&contextBox.x>=0&&contextBox.y>=0&&contextBox.x+contextBox.width<=1601&&contextBox.y+contextBox.height<=1001,'Контекстное меню вне экрана');
  await page.keyboard.press('Escape');
  await context.waitFor({state:'hidden'});
  await editor.fill('Тестовый пост');await editor.press('Control+a');
  await page.getByRole('button',{name:'Формат',exact:true}).click();
  await page.getByRole('dialog',{name:'Формат текста'}).getByRole('button',{name:'Ссылка'}).click();
  const linkDialog=page.getByRole('dialog',{name:'Вставка'});
  await linkDialog.getByLabel('Ссылка',{exact:true}).fill('https://example.com/');
  await linkDialog.getByRole('button',{name:'Вставить',exact:true}).click();
  await page.locator('.block-editor a[href="https://example.com/"]').waitFor();
  await editor.fill('Тестовый пост');await editor.press('End');await editor.press('Enter');
  const pasteTarget=page.locator('.block-editor [data-inline-editor]').nth(1);
  await pasteTarget.evaluate(el=>{const data=new DataTransfer();data.setData('text/plain','## Вставленный заголовок\n\n**Вставленный текст**');
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));});
  await page.locator('.block-h2').filter({hasText:'Вставленный заголовок'}).waitFor();
  await page.locator('.block-editor strong').filter({hasText:'Вставленный текст'}).waitFor();
  const firstBlocks=page.locator('.block-page > .editor-block');
  const beforeDrag=await firstBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId));
  const handle=firstBlocks.nth(0).getByRole('button',{name:'Перетащить блок'});
  const grip=await handle.boundingBox(),destination=await firstBlocks.nth(1).boundingBox();
  assert.ok(grip&&destination);
  const gutterX=grip.x+grip.width/2;
  await page.mouse.move(gutterX,grip.y+grip.height/2);
  assert.equal(await handle.evaluate(el=>getComputedStyle(el.parentElement).opacity),'1','Ручка видна при наведении слева');
  await page.mouse.down();
  await page.mouse.move(gutterX,destination.y+destination.height*.8,{steps:12});
  await page.mouse.up();
  const afterDrag=await firstBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId));
  assert.equal(afterDrag[1],beforeDrag[0],'Перетаскивание блока мышью');
  await page.getByRole('button',{name:'Отменить',exact:true}).click();
  assert.deepEqual(await firstBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId)),beforeDrag);
  await firstBlocks.first().getByRole('button',{name:'Перетащить блок'}).click();
  const firstRect=await firstBlocks.first().boundingBox(), gripRect=await firstBlocks.first().getByRole('button',{name:'Перетащить блок'}).boundingBox();
  assert.ok(firstRect.x-gripRect.x-gripRect.width>=5,'Зазор между ручкой и блоком');
  assert.equal(await firstBlocks.first().evaluate(el=>el.classList.contains('block-node-selected')),true,'Ручка выбирает блок');
  assert.equal(await page.locator('.block-handle details').count(),0,'Меню с тремя точками удалено');
  await page.keyboard.press('Delete');
  assert.deepEqual(await firstBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId)),beforeDrag.slice(1),'Delete удаляет выбранный блок');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await firstBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId)),beforeDrag,'Отмена удаления');
  await page.getByRole('button',{name:'＋ Добавить блок',exact:true}).click();
  await page.getByRole('dialog',{name:'Добавить блок'}).getByRole('button',{name:/Обычный текст$/}).click();
  const emptyBlock=firstBlocks.last(),emptyText=emptyBlock.getByRole('textbox',{name:'Текст',exact:true});
  await emptyText.fill('Временный текст');await emptyText.fill('');
  assert.equal(await firstBlocks.count(),beforeDrag.length+1,'Блок остаётся во время ввода');
  await firstBlocks.first().getByRole('textbox',{name:'Текст',exact:true}).click();
  assert.equal(await firstBlocks.count(),beforeDrag.length+1,'Пустой блок остаётся после выхода');
  await emptyText.press('Home');await emptyText.press('Backspace');
  assert.deepEqual(await firstBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId)),beforeDrag,'Backspace объединяет соседние блоки');
  for(const [label,dialog,selector] of [
    ['Формула','Формула','.block-type-mathematical_expression'],
    ['Карта','Карта','.block-type-map'],
    ['Кнопки в посте','Кнопки в посте','.block-type-buttons']
  ]){
    await page.getByRole('button',{name:/Блоки/}).click();
    await page.getByRole('dialog',{name:'Добавить блок'}).getByRole('button',{name:new RegExp(label+'$')}).click();
    await page.getByRole('dialog',{name:dialog,exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:dialog,exact:true}).waitFor({state:'hidden'});
    const block=page.locator(selector).last();await block.waitFor();
    await block.getByRole('button',{name:'Перетащить блок'}).click();
    await page.keyboard.press('Delete');
    await block.waitFor({state:'detached'});
  }
  await page.getByRole('button',{name:/Блоки/}).click();
  const picker=page.getByRole('dialog',{name:'Добавить блок'});
  const command=label=>picker.getByRole('button',{name:new RegExp(label+'$')});
  for(const entry of catalog)assert.ok(await command(entry.label).count(),entry.key);
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  // Insert every menu command through the UI. File commands open a native picker.
  for(const entry of catalog.filter(x=>!['photo','video','audio','document','gallery','collage','slideshow'].includes(x.key))){
    await page.getByRole('button',{name:/Блоки/}).click();
    await command(entry.label).click();
    const dialog=page.getByRole('dialog',{name:'Вставка'});
    if(await dialog.count()){
      // Portal controls must inherit Workspace colors, including native selects and textareas.
      if(entry.key==='inlineButton'||entry.key==='footnote'){
        const controls=dialog.locator('input:not([type=checkbox]), select, textarea');
        for(const control of await controls.all()){
          const color=await control.evaluate(el=>getComputedStyle(el).backgroundColor);
          assert.notEqual(color,'rgb(255, 255, 255)','Белое поле в тёмном диалоге');
        }
        assert.equal(await dialog.evaluate(el=>getComputedStyle(el).colorScheme),'dark');
        await page.setViewportSize({width:390,height:650});
        const box=await dialog.boundingBox();
        assert.ok(box&&box.x>=8&&box.x+box.width<=382&&box.y>=8&&box.y+box.height<=642,'Диалог выходит за экран');
        if(screenshots)await page.screenshot({path:join(screenshots,'dialog-'+entry.key+'.png')});
        await dialog.getByRole('button',{name:'Вставить',exact:true}).focus();
        await page.keyboard.press('Tab');
        assert.equal(await dialog.getByRole('button',{name:'Закрыть',exact:true}).evaluate(el=>el===document.activeElement),true,'Tab вышел за пределы диалога');
        await page.setViewportSize({width:1600,height:1000});

      }

      if(entry.key==='inlineButton')await dialog.getByLabel('Ссылка').fill('https://example.com/');
      if(entry.key==='section'){
        await dialog.getByLabel('Заголовок').selectOption('new');
        await dialog.getByLabel('Название якоря').fill('Новый раздел');
      }
      if(entry.key==='footnote')await dialog.getByLabel('Текст сноски').fill('Проверка сноски');
      await dialog.getByRole('button',{name:'Вставить',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
    }
    if(entry.key.startsWith('heading')||['paragraph','pullquote','footer'].includes(entry.key)){
      await page.locator('.editor-block.selected').last().locator('[data-inline-editor]').first().fill('Текст блока');
    }
    if(entry.key==='code'){
      await page.getByRole('textbox',{name:'Код'}).last().fill('const value = 1;');
      await page.getByLabel('Выбрать язык блока кода').last().selectOption('js');
    }
    if(entry.key==='math'){
      const formula=page.getByRole('dialog',{name:'Формула'});
      await formula.getByLabel('Код формулы').fill('x^2');
      await formula.getByRole('button',{name:'Готово'}).click();
      await page.getByRole('button',{name:'Изменить формулу'}).last().waitFor();
    }
    if(entry.key==='map'){
      const map=page.getByRole('dialog',{name:'Карта'});
      await map.getByText('Координаты и масштаб').click();
      await map.getByLabel('Широта').fill('55.8');
      await map.getByRole('button',{name:'Квадрат'}).click();
      await map.getByRole('button',{name:'Вставить'}).click();
      await page.locator('.block-map').last().getByRole('img',{name:'Предпросмотр карты'}).waitFor();
    }
    if(['buttons','button'].includes(entry.key)){
      const buttons=page.getByRole('dialog',{name:'Кнопки в посте'});
      await buttons.getByLabel('Текст',{exact:true}).fill('Подробнее');
      await buttons.getByLabel('Ссылка').fill('https://example.com/info');
      if(entry.key==='buttons'){
        await buttons.getByRole('button',{name:'Синяя'}).click();
        await buttons.getByRole('button',{name:/Ещё кнопка/}).click();
        await buttons.getByLabel('Текст',{exact:true}).fill('Код');
        await buttons.getByRole('button',{name:'Копирует текст'}).click();
        await buttons.getByLabel('Текст для копирования').fill('FABER');
      }
      await buttons.getByRole('button',{name:'Готово'}).click();
      await page.locator('.block-buttons').last().getByRole('button',{name:/Подробнее/}).waitFor();
    }
    if(entry.key==='quote'){
      const quote=page.locator('.block-type-blockquote').last();
      const text=quote.getByRole('textbox',{name:'Текст',exact:true}).first();
      await text.fill('Цитата');await text.press('End');await text.press('Enter');
      await quote.getByRole('textbox',{name:'Текст',exact:true}).last().press('Enter');
      const focused=page.locator('[contenteditable="true"]:focus');
      assert.equal(await focused.evaluate(el=>el.closest('.editor-block').parentElement.classList.contains('block-page')),true,'Выход из цитаты');
      await focused.fill('После цитаты');
    }
    assert.equal(await page.locator('.block-editor [role="alert"]').count(),0,entry.key);
  }
  // Every inserted top-level block can be moved, copied and removed.
  // Undo must restore the exact order and stable IDs after each operation.
  const topBlocks=page.locator('.block-page > .editor-block');
  const blockOrder=()=>topBlocks.evaluateAll(els=>els.map(el=>el.dataset.blockId));
  const originalOrder=await blockOrder();
  const undo=()=>page.getByRole('button',{name:'Отменить',exact:true}).click();
  async function blockAction(id,label){
    await page.locator(`[data-block-id="${id}"]`).hover({position:{x:1,y:2}});
    const handle=page.locator(`[data-block-id="${id}"] > .block-handle > .block-drag-handle`);
    await handle.click({button:'right'});
    await page.getByRole('dialog',{name:'Действия с блоком'}).getByRole('button',{name:label,exact:true}).click();
  }
  for(const [index,id] of originalOrder.entries()){
    const block=page.locator(`[data-block-id="${id}"]`);
    const editable=block.locator('[data-inline-editor], input[type="text"], textarea').first();
    if(await editable.count()){
      const before=await editable.evaluate(el=>el.matches('input,textarea')?el.value:el.innerText);
      await editable.fill('Проверка редактирования блока');
      await undo();
      assert.equal(await editable.evaluate(el=>el.matches('input,textarea')?el.value:el.innerText),before,'Отмена правки '+id);
    }
    const direction=index===originalOrder.length-1?'Вверх':'Вниз';
    await blockAction(id,direction);
    const moved=[...originalOrder],to=index+(direction==='Вверх'?-1:1);
    [moved[index],moved[to]]=[moved[to],moved[index]];
    assert.deepEqual(await blockOrder(),moved,'Перемещение '+id);
    await undo();assert.deepEqual(await blockOrder(),originalOrder,'Отмена перемещения '+id);
    await blockAction(id,'Дублировать');
    assert.equal((await blockOrder()).length,originalOrder.length+1,'Копия '+id);
    await undo();assert.deepEqual(await blockOrder(),originalOrder,'Отмена копирования '+id);
    await blockAction(id,'Удалить');
    assert.equal((await blockOrder()).length,originalOrder.length-1,'Удаление '+id);
    await undo();assert.deepEqual(await blockOrder(),originalOrder,'Отмена удаления '+id);
  }
  const list=page.locator('.block-list').first(),items=list.getByRole('textbox',{name:'Пункт списка'});
  await items.first().fill('Первый');await list.getByRole('button',{name:'＋ Пункт'}).first().click();
  await items.nth(1).fill('Второй');await items.nth(1).press('Tab');
  await list.locator('.block-list').waitFor();await items.nth(1).press('Shift+Tab');
  await list.locator('.block-list').waitFor({state:'detached'});await items.nth(1).press('Alt+ArrowUp');
  assert.equal(await items.first().innerText(),'Второй');
  assert.ok(await page.getByRole('img',{name:'Предпросмотр карты'}).count());
  await page.getByRole('button',{name:/Настройки поста/}).click();
  assert.equal(await page.getByLabel('Хэштеги',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Подпись',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Закрыть панель'}).click();
  const coverMenu=page.getByRole('dialog',{name:'Шаблоны обложек'});
  await page.getByRole('button',{name:'Добавить обложку'}).click();
  await coverMenu.getByRole('button',{name:'Faber Lab · скриншот'}).click();
  const coverEditor=page.getByRole('dialog',{name:'Редактор обложки'});
  const coverFrame=coverEditor.frameLocator('iframe');
  await coverFrame.getByRole('textbox',{name:'Заголовок обложки'}).fill('Новая обложка');
  await coverFrame.getByRole('textbox',{name:'Название инструмента'}).fill('Инструмент');
  await selectPhoto(()=>coverEditor.getByRole('button',{name:'Загрузить скриншот'}).click());
  await coverEditor.getByRole('button',{name:'Заменить скриншот'}).waitFor();
  await coverEditor.getByRole('slider',{name:'Масштаб'}).press('ArrowRight');
  const coverRequest=page.waitForRequest(req=>req.url().endsWith('/api/workspace/v1/cover')&&req.method()==='POST');
  await coverEditor.getByRole('button',{name:'Применить'}).click();
  const submittedCover=(await coverRequest).postDataJSON();
  assert.equal(submittedCover.title,'Новая обложка');
  assert.equal(submittedCover.toolName,'Инструмент');
  assert.equal(submittedCover.templateId,'faber-technology');
  assert.ok(submittedCover.frame.zoom>1);
  await coverEditor.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Открыть обложку'}).click();
  await coverFrame.getByRole('textbox',{name:'Заголовок обложки'}).fill('Незавершённое изменение');
  await coverEditor.getByRole('button',{name:'Отмена',exact:true}).click();
  await page.getByRole('button',{name:'Открыть обложку'}).click();
  assert.equal(await coverFrame.getByRole('textbox',{name:'Заголовок обложки'}).innerText(),'Новая обложка');
  await coverEditor.getByRole('button',{name:'Отмена',exact:true}).click();
  await page.getByRole('button',{name:'Сменить шаблон'}).click();
  await selectPhoto(()=>coverMenu.getByRole('button',{name:'Загрузить готовую'}).click());
  await page.getByRole('button',{name:'Открыть обложку'}).click();
  await page.getByRole('dialog',{name:'Готовая обложка'}).waitFor();
  await page.getByRole('dialog',{name:'Готовая обложка'}).getByRole('button',{name:'Закрыть',exact:true}).last().click();
  await page.getByRole('button',{name:/Настройки поста/}).click();
  await page.getByRole('button',{name:'Убрать обложку'}).click();
  await page.getByRole('button',{name:'Закрыть панель'}).click();
  await page.getByRole('button',{name:'＋ Добавить блок',exact:true}).click();await command('Обычный текст').click();
  const tagText=page.locator('.block-page > .editor-block').last().getByRole('textbox',{name:'Текст',exact:true});
  await tagText.fill('#faber_тест');await tagText.press('End');await tagText.press('Enter');
  await page.locator('.block-page > .editor-block').last().getByRole('textbox',{name:'Текст',exact:true}).fill('Faber Lab');
  await page.locator('.block-editor [data-inline-editor]').filter({hasText:'Faber Lab'}).last().waitFor();
  async function selectPhoto(action,count=1){
    const chooser=page.waitForEvent('filechooser');await action();
    const files=Array.from({length:count},(_,i)=>({name:i===0?'sample.png':'sample-'+i+'.png',mimeType:'image/png',buffer:png}));
    await (await chooser).setFiles(files);
  }
  await page.getByRole('button',{name:/Блоки/}).click();
  await selectPhoto(()=>command('Фото').click());
  await page.locator('.block-media img').first().waitFor();
  for(const label of ['Галерея','Коллаж','Слайд-шоу']){
    const count=await page.locator('.block-media img').count();
    await page.getByRole('button',{name:/Блоки/}).click();await command(label).click();
    await selectPhoto(()=>page.getByRole('button',{name:'＋ Медиа'}).last().click(),2);
    await page.locator('.block-media img').nth(count+1).waitFor({state:'attached'});
    if(label==='Слайд-шоу'){
      const slideshow=page.locator('.group-slideshow').last();
      await slideshow.getByRole('button',{name:'Следующее медиа'}).click();
      assert.equal(await slideshow.locator('.block-group-item:visible').count(),1,'Один слайд виден');
      await slideshow.getByRole('button',{name:'Предыдущее медиа'}).click();
    }
  }
  if(screenshots){
    for(const type of ['blockquote','details','pullquote','table','map','buttons','pre','mathematical_expression','photo','collage','slideshow']){
      const block=page.locator('.block-type-'+type).first();
      if(await block.count())await block.screenshot({path:join(screenshots,'block-'+type+'.png')});
    }
  }
  const mediaCount=await page.locator('.block-media img').count();
  await page.getByRole('textbox',{name:'Подпись медиа'}).first().fill('Подпись сохраняется');
  const replaced=page.waitForResponse(r=>r.url().endsWith('/api/workspace/v1/media')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Настроить медиа'}).first().click();
  await selectPhoto(()=>page.getByRole('button',{name:'Заменить файл'}).first().click());await replaced;
  assert.equal(await page.locator('.block-media img').count(),mediaCount);
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  const savedPost=[...rows.values()][0].document,saved=savedPost.blockDocument;
  assert.equal(savedPost.signature,'');assert.equal(savedPost.hashtags,'');
  assert.ok(JSON.stringify(saved).includes('#faber_тест'));assert.ok(JSON.stringify(saved).includes('Faber Lab'));
  assert.ok(JSON.stringify(saved).includes('Подпись сохраняется'));
  assert.ok(saved,'Block document was not saved');
  const headings=saved.blocks.filter(b=>b.type==='heading').map(b=>b.size);
  for(let size=1;size<=6;size++)assert.ok(headings.includes(size),'H'+size);
  for(const type of ['gallery','collage','slideshow']){
    const group=saved.blocks.find(b=>b.type===type);
    assert.deepEqual(group.children.map(b=>b.filename),['sample.png','sample-1.png'],type);
  }
  const encoded=JSON.stringify(saved);
  for(const type of ['paragraph','list','blockquote','expandable_blockquote','divider','details','pullquote','footer','table','map','buttons','pre','mathematical_expression','reference','anchor','button','anchor_link','date_time','reference_link','photo','gallery','collage','slideshow'])
    assert.ok(encoded.includes('"type":"'+type+'"'),'Missing '+type);
  await page.getByRole('button',{name:'Вид в Telegram',exact:true}).click();
  const bubble=page.locator('.post-preview .tg-bubble');await bubble.waitFor();
  for(const selector of ['.tg-heading','.tg-paragraph','pre','blockquote','.tg-expandable-quote','hr','details','footer',
    '.tg-pullquote','.tg-table.bordered','.rich-map-viewport[role="img"]','.tg-buttons a','.tg-formula',
    '.tg-inline-button','figure img','.tg-album','.tg-collage','.tg-slideshow'])
    assert.ok(await bubble.locator(selector).count(),'Нет в предпросмотре '+selector);
  await bubble.getByRole('button',{name:'Показать полностью'}).click();
  await bubble.getByRole('button',{name:'Свернуть'}).waitFor();
  await page.getByRole('button',{name:'Визуально',exact:true}).click();
  await page.locator('.block-editor').waitFor();
  await page.getByRole('button',{name:/Блоки/}).click();await command('Таблица').click();
  await page.getByRole('textbox',{name:'Ячейка 2-2'}).last().fill('Ячейка');
  await page.getByRole('button',{name:'Добавить строку'}).last().click();
  await page.getByRole('textbox',{name:'Ячейка 1-1'}).last().click();
  await page.getByRole('textbox',{name:'Ячейка 2-2'}).last().click({modifiers:['Shift']});
  await page.getByRole('button',{name:'Объединить ячейки'}).last().click();
  const mergedTable=page.locator('.block-table').last();
  assert.equal(await mergedTable.locator('td[colspan="2"][rowspan="2"]').count(),1);
  await page.getByRole('button',{name:'Настройки таблицы'}).last().click();
  const tableSettings=page.getByRole('dialog',{name:'Настройки таблицы'});
  await tableSettings.getByRole('button',{name:'Разделить ячейку'}).click();
  await page.getByRole('button',{name:'Настройки таблицы'}).last().click();
  await tableSettings.getByLabel('Полосы').check();
  await tableSettings.getByRole('button',{name:'Готово'}).click();
  await page.getByRole('button',{name:/Блоки/}).click();await command('Сворачиваемый блок').click();
  await page.getByRole('textbox',{name:'Текст',exact:true}).last().fill('Вложенный текст');
  await page.getByRole('button',{name:'Markdown',exact:true}).click();
  assert.match(await readMarkdown(),/Вложенный текст/);
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  await fillMarkdown('\x60\x60\x60faber-block\n{');
  await page.getByRole('button',{name:'Визуально',exact:true}).click();
  await page.getByText(/Проверьте Markdown/).first().waitFor();
  await markdown().waitFor();
  conflictNext=true;await fillMarkdown('**Новая версия**');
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
  const review=page.getByRole('dialog',{name:'Проверка публикации'});
  await review.locator('.tg-bubble strong').getByText('Текст сохранённой версии').waitFor();
  await review.getByRole('button',{name:'Запланировать'}).click();
  const schedule=page.getByRole('dialog',{name:'Расписание публикации'});
  await schedule.waitFor();
  await schedule.getByLabel('Часовой пояс').fill('Europe/Moscow');
  await schedule.getByRole('button',{name:'Сохранить расписание'}).click();
  await schedule.waitFor({state:'hidden'});
  await review.waitFor({state:'hidden'});
  assert.equal(scheduleRequests[0].zone,'Europe/Moscow');
  await page.getByText('Публикации и расписание').click();
  await page.getByRole('button',{name:'Перенести'}).click();
  await schedule.waitFor();
  assert.equal(await schedule.getByLabel('Часовой пояс').inputValue(),'Europe/Moscow');
  await page.keyboard.press('Escape');
  await schedule.waitFor({state:'hidden'});
  await review.waitFor();
  await review.getByRole('button',{name:'Подтвердить публикацию'}).click();
  await page.getByText('Опубликовано',{exact:true}).first().waitFor();assert.equal(publishes,1);
  assert.match([...rows.values()][0].document.markdown,/Новая версия/);assert.deepEqual(errors,[]);
  await page.getByRole('button',{name:'К списку постов'}).click();
  await page.getByRole('heading',{name:'Посты'}).waitFor();
  await page.locator('.result-card').first().click();
  await page.locator('.block-editor').waitFor();
  await page.getByRole('button',{name:'К списку постов'}).click();
  await page.reload();await page.getByRole('heading',{name:'Посты'}).waitFor();
  await page.getByRole('button',{name:/Новый пост/}).click();
  await page.getByRole('button',{name:'Markdown',exact:true}).click();
  assert.equal(await page.getByLabel('Версия текста').count(),0);
  await fillMarkdown('Текст для всех каналов');
  await page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await page.getByText('Сохранено',{exact:true}).waitFor();
  const savedDocument=[...rows.values()].at(-1).document;
  assert.match(savedDocument.markdown,/Текст для всех каналов/);
  assert.deepEqual(savedDocument.variants,{});
  await page.getByRole('button',{name:'Визуально',exact:true}).click();
  await selectPhoto(()=>page.getByRole('toolbar').getByRole('button',{name:'Файл',exact:true}).click());
  const document=page.locator('.block-editor .document-attachment');
  await document.waitFor();
  assert.equal(await document.getAttribute('download'),'sample.png');
  assert.match(await document.innerText(),/68 Б/);
  await page.getByRole('button',{name:/Блоки/}).click();
  await command('Сворачиваемый блок').click();
  const inside=page.locator('.block-container.details .block-nested [data-inline-editor]');
  await inside.fill('Абзац внутри блока');
  await page.getByRole('toolbar').getByRole('button',{name:'По центру'}).click();
  const blockId=await inside.evaluate(el=>el.closest('[data-block-id]').dataset.blockId);
  await page.getByRole('button',{name:'Свернуть в редакторе'}).click();
  await inside.waitFor({state:'hidden'});
  validatePreview=true;
  await page.getByRole('button',{name:'Публикация',exact:true}).click();
  await review.getByRole('button',{name:'Перейти к блоку'}).waitFor();
  assert.ok(await review.getByRole('button',{name:'Подтвердить публикацию'}).isDisabled());
  await review.getByRole('button',{name:'Перейти к блоку'}).click();
  await review.waitFor({state:'hidden'});
  const focused=page.locator(`[data-block-id="${blockId}"].has-publication-issue`);
  await focused.waitFor();
  assert.equal(await focused.evaluate(el=>document.activeElement===el),true);
  assert.match(await focused.innerText(),/Выберите выравнивание слева/);
  await page.getByRole('toolbar').getByRole('button',{name:'Слева'}).click();
  await focused.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Публикация',exact:true}).click();
  await review.getByRole('button',{name:'Подтвердить публикацию'}).waitFor();
  assert.equal(await review.getByRole('button',{name:'Подтвердить публикацию'}).isEnabled(),true);
  assert.equal(publishes,1);
  assert.deepEqual(errors,[]);
  // A newly connected channel is available to publication settings immediately.
  manageAccess=true;
  await page.goto(process.env.TEST_URL||'http://localhost:3210/dot');
  const workspaceNav=page.getByRole('navigation',{name:'Разделы Workspace'});
  await workspaceNav.getByRole('button',{name:'Настройки',exact:true}).click();
  await page.getByRole('button',{name:'Настроить доступ',exact:true}).click();
  const access=page.getByRole('dialog',{name:'Доступ к Workspace'});
  await access.getByLabel('Обнаруженные каналы').selectOption('-1002');
  await access.getByRole('button',{name:'Подключить выбранный'}).click();
  await access.getByLabel('Новый канал',{exact:true}).waitFor();
  await access.getByRole('button',{name:'Закрыть'}).click();
  await workspaceNav.getByRole('button',{name:'Посты',exact:true}).click();
  await page.getByRole('button',{name:'Настройки публикации'}).click();
  assert.equal(await page.getByRole('button',{name:'Доступ',exact:true}).count(),0);
  await page.getByLabel('Приватный тестовый канал').getByRole('option',{name:'Новый канал'}).waitFor({state:'attached'});
  await page.getByLabel('Приватный тестовый канал').selectOption('-1002');
  const mini=await browser.newPage({viewport:{width:1200,height:850}});
  await mini.addInitScript(()=>{
    let callback;
    const app={colorScheme:'light',ready(){},onEvent(name,fn){if(name==='themeChanged')callback=fn;},offEvent(){},
      change(scheme){this.colorScheme=scheme;callback?.();}};
    window.Telegram={WebApp:app};
  });
  await mini.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    return route.fulfill({json:path==='/api/dot/me'?{role:'editor'}:{rows:[],telegramLogin:false}});
  });
  await mini.goto((process.env.TEST_URL||'http://localhost:3210/dot')+'#tgWebAppData=test&tgWebAppColorScheme=light');
  await mini.locator('html[data-workspace-theme="light"]').waitFor();
  await mini.getByLabel('Тема Workspace').selectOption('dark');
  await mini.locator('html[data-workspace-theme="dark"]').waitFor();
  await mini.evaluate(()=>window.Telegram.WebApp.change('dark'));
  await mini.getByLabel('Тема Workspace').selectOption('auto');
  await mini.evaluate(()=>window.Telegram.WebApp.change('light'));
  await mini.locator('html[data-workspace-theme="light"]').waitFor();
  await mini.getByRole('navigation',{name:'Разделы Workspace'}).getByRole('button',{name:/Посты/}).click();
  await mini.getByRole('button',{name:/Новый пост/}).click();
  await mini.locator('.desktop-editor-actions').getByLabel('Тема Workspace').waitFor();
  await mini.locator('.block-editor [contenteditable="true"]').first().fill('Проверка светлой темы');
  if(screenshots)await mini.screenshot({path:join(screenshots,'miniapp-light.png')});
  await mini.setViewportSize({width:390,height:844});
  await mini.getByRole('button',{name:'Действия с постом'}).click();
  await mini.getByRole('dialog',{name:'Действия с постом'}).getByLabel('Тема Workspace').selectOption('dark');
  await mini.locator('html[data-workspace-theme="dark"]').waitFor();
  await mini.close();
  // Open saved media blocks without requiring a live Blob upload in this test.
  const media=['photo','video','animation','audio','document'].map(type=>({...createBlock(type),assetId:crypto.randomUUID(),filename:type+'.bin'}));
  videoIds.add(media.find(b=>b.type==='video').assetId);
  const fixtureBlocks={version:2,blocks:[{...createBlock('paragraph'),text:['Медиа для проверки ',{type:'spoiler',text:'Секрет'}]},...media]};
  const fixture={...emptyDocument(),blockDocument:fixtureBlocks,markdown:exportMarkdown(fixtureBlocks)};
  const fixtureId=crypto.randomUUID();
  rows.set(fixtureId,{id:fixtureId,revision:1,document:fixture,origin:'manual',updated_at:new Date().toISOString()});
  await page.goto(process.env.TEST_URL||'http://localhost:3210/dot');
  await page.getByRole('navigation',{name:'Разделы Workspace'}).getByRole('button',{name:/Посты/}).click();
  await page.locator('.result-card').filter({hasText:'Медиа для проверки'}).click();
  const canvas=page.locator('.block-editor');await canvas.waitFor();
  for(const selector of ['.block-media img','.block-media video','.block-media audio','.block-media .document-attachment'])
    assert.ok(await canvas.locator(selector).count(),'Нет в редакторе '+selector);
  await page.getByRole('button',{name:'Вид в Telegram',exact:true}).click();
  const mediaBubble=page.locator('.post-preview .tg-bubble');await mediaBubble.waitFor();
  for(const selector of ['figure img','figure video','figure audio','.document-attachment'])
    assert.ok(await mediaBubble.locator(selector).count(),'Нет в предпросмотре '+selector);
  await mediaBubble.getByRole('button',{name:'Показать спойлер'}).click();
  assert.equal(await mediaBubble.getByRole('button',{name:'Показать спойлер'}).count(),0);
  await page.getByRole('button',{name:'Настройки поста'}).click();
  await page.getByRole('button',{name:'Сохранить как шаблон'}).click();
  const templateDialog=page.getByRole('dialog',{name:'Сохранить шаблон поста'});
  await templateDialog.getByLabel('Название шаблона').fill('Технологии');
  await templateDialog.getByRole('button',{name:'Сохранить шаблон',exact:true}).click();
  await templateDialog.waitFor({state:'hidden'});
  assert.equal(templates.size,1);
  assert.equal([...templates.values()][0].document.target,'');
  await page.goto(process.env.TEST_URL||'http://localhost:3210/dot');
  await page.getByRole('navigation',{name:'Разделы Workspace'}).getByRole('button',{name:/Посты/}).click();
  await page.getByRole('button',{name:'Шаблоны постов',exact:true}).click();
  await page.getByRole('heading',{name:'Технологии',exact:true}).waitFor();
  await page.getByRole('button',{name:'Создать черновик'}).click();
  await page.locator('.block-editor').getByText('Медиа для проверки',{exact:false}).first().waitFor();
  assert.equal([...rows.values()].at(-1).document.target,'');
  const draftToRemove=[...rows.values()].at(-1);
  await page.getByRole('button',{name:'Настройки поста'}).click();
  await page.getByRole('button',{name:'Удалить пост',exact:true}).click();
  const deleteDialog=page.getByRole('dialog',{name:'Удалить пост?'});
  await deleteDialog.getByRole('button',{name:'Отмена',exact:true}).click();
  assert.equal(removalRequests,0);
  await page.getByRole('button',{name:'Настройки поста'}).click();
  await page.getByRole('button',{name:'Удалить пост',exact:true}).click();
  await deleteDialog.getByRole('button',{name:'Удалить пост',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Пост удалён'}).waitFor();
  assert.equal(rows.has(draftToRemove.id),false);
  assert.equal(removalRequests,1);
  await page.getByRole('button',{name:'Все посты',exact:true}).click();
  await page.getByRole('button',{name:/Удалить пост «Медиа для проверки/}).click();
  await deleteDialog.getByRole('button',{name:'Удалить пост',exact:true}).click();
  await deleteDialog.waitFor({state:'hidden'});
  assert.equal(rows.has(fixtureId),false);
  assert.equal(removalRequests,2);
  assert.deepEqual(errors,[]);
  console.log('Каталог, вложенные блоки, Markdown, конфликт, предпросмотр и публикация проверены');
}catch(e){await page.screenshot({path:'workspace-editor-failure.png',fullPage:true});console.error((await page.locator('body').innerText()).slice(0,3000),errors);throw e;}
finally{await browser.close();}

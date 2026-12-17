import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { connectPartner, connectPartnerChannel, grantPartnerChannel, partnerSettings, partnerWebhook, partnerToken, assertWorkspaceDocument } from '../lib/workspace-partners.mjs';
import { createPost, listPosts } from '../lib/workspace-posts.mjs';
import { emptyDocument, compileDocument } from '../lib/post-document.mjs';
import { createBlock } from '../lib/post-blocks.mjs';
import { previewPost } from '../lib/publishing.mjs';
import { convertMediaEmoji, managedEmojiSets } from '../lib/workspace-emoji-conversion.mjs';
import { randomUUID } from 'node:crypto';

test('Partner bots use isolated channels, credentials and documents',async()=>{
  const engine=new PGlite(),query=async(sql,args)=>{const r=await engine.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0};};
  const db={query,connect:async()=>({query,release(){}})},previous=globalThis.fetch;
  const token='123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi';let webhook;
  process.env.DOT_SESSION_SECRET='test-secret-with-at-least-thirty-two-characters';
  process.env.PUBLIC_BASE_URL='https://example.com';process.env.TELEGRAM_BOT_TOKEN='main';
  globalThis.fetch=async(url,options)=>{
    assert.ok(url.includes(token));const method=url.split('/').at(-1);
    let result=true;
    if(method==='getMe')result={id:123456,username:'partner_bot'};
    if(method==='getChat')result={id:-100555,type:'channel',title:'Партнёр'};
    if(method==='getChatMember')result={status:'administrator',can_post_messages:true};
    if(method==='setWebhook')webhook=JSON.parse(options.body);
    if(method==='getStickerSet')result={title:'Пак',stickers:[{custom_emoji_id:'98765',emoji:'✨'}]};
    return Response.json({ok:true,result});
  };
  try{
    for(const f of ['schema','dot','workspace'])await engine.exec(await readFile(new URL('../db/'+f+'.sql',import.meta.url),'utf8'));
    const root={owner:true,id:null},owner={owner:false,id:'10',targets:[]};
    const result=await connectPartner(db,root,{token,owner:'10',replaceWebhook:true});
    const id=result.rows[0].id;
    assert.ok(webhook.url.endsWith('/'+id));assert.equal(await partnerToken(db,'telegram:-100555'),undefined);
    await assert.rejects(partnerWebhook(db,id,'wrong'));
    assert.equal((await partnerWebhook(db,id,webhook.secret_token)).token,token);
    await connectPartnerChannel(db,owner,id,'-100555');
    assert.equal(await partnerToken(db,'telegram:-100555'),token);
    await grantPartnerChannel(db,owner,id,{telegramId:'11',target:'telegram:-100555'});
    assert.ok((await partnerSettings(db,owner)).members.some(m=>String(m.telegram_id)==='11'));
    await assert.rejects(partnerSettings(db,{owner:false,id:'12'}));
    await assert.rejects(grantPartnerChannel(db,{owner:false,id:'12'},id,{telegramId:'12',target:'telegram:-100555'}));
    const doc={...emptyDocument(),markdown:'Партнёрский пост',target:'telegram:-100555'};
    await assertWorkspaceDocument(db,doc,id);
    await assert.rejects(assertWorkspaceDocument(db,{...doc,variants:{'telegram:-100999':{markdown:'x'}}},id));
    const post=await createPost(db,doc,'',id);
    await createPost(db,{...emptyDocument(),markdown:'Основной',target:'telegram:-100999'});
    assert.equal((await listPosts(db,{workspaceId:id})).rows.length,1);
    assert.equal((await listPosts(db,{workspaceId:null})).rows.length,1);
    await assert.rejects(previewPost(db,post.id,1,'telegram:-100999'));
    const form=new FormData();for(const [k,v] of Object.entries({requestId:randomUUID(),owner:'10',title:'Пак',fallback:'✨',format:'static',test:'true'}))form.set(k,v);
    form.set('file',new Blob([Buffer.from([0x89,0x50,0x4e,0x47])],{type:'image/png'}),'emoji.png');
    const converted=await convertMediaEmoji(db,form,id);assert.equal(converted.item.id,'98765');
    assert.deepEqual(await convertMediaEmoji(db,form,id),converted);
    assert.equal((await managedEmojiSets(db,id)).length,1);assert.equal((await managedEmojiSets(db,null)).length,0);
  }finally{globalThis.fetch=previous;await engine.close();}
});

test('Gallery compiles to an album without silently replacing block types',()=>{
  const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'];
  const group={...createBlock('gallery'),caption:'Галерея',children:ids.map(assetId=>({...createBlock('photo'),assetId}))};
  const doc={...emptyDocument(),blockDocument:{version:2,blocks:[group]}};
  const plan=compileDocument(doc);
  assert.equal(plan.method,'sendMediaGroup');assert.deepEqual(plan.errors,[]);
  assert.equal(plan.album[0].caption,'Галерея');assert.deepEqual(plan.album.map(x=>x.assetId),ids);
  assert.ok(compileDocument({...doc,buttons:[{text:'Кнопка',url:'https://example.com',row:0}]}).errors.length);
});

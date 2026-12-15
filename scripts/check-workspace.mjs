import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
const env=Object.fromEntries((await readFile('C:/FaberLab/telegram-bot/.env.dot.local','utf8')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(x=>x.split(/=(.*)/s).slice(0,2)));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto('https://faberlab-telegram-bot.vercel.app/dot');
await page.locator('input[type=password]').fill(env.EDITOR_BOARD_PASSWORD);
await page.getByRole('button',{name:'Войти',exact:true}).click();
await page.getByRole('button',{name:/01Канбан/}).waitFor();
await page.screenshot({path:'C:/FaberLab/tmp/workspace-desktop.png',fullPage:true});
for(const name of ['02Шаблоны','03Посты','04Компании','05Настройки']){await page.getByRole('button',{name,exact:true}).click();await page.waitForTimeout(500);}
await page.screenshot({path:'C:/FaberLab/tmp/workspace-settings.png',fullPage:true});
await page.setViewportSize({width:390,height:844});
await page.locator('nav button').nth(2).click();
await page.screenshot({path:'C:/FaberLab/tmp/workspace-mobile.png',fullPage:true});
console.log(JSON.stringify({errors,overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)}));
await browser.close();


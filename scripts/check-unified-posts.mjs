import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
const env=Object.fromEntries((await readFile('C:/FaberLab/telegram-bot/.env.dot.local','utf8')).replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(x=>x.split(/=(.*)/s).slice(0,2)));
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('https://faberlab-telegram-bot.vercel.app/dot');
 await page.locator('input[type=password]').fill(env.EDITOR_BOARD_PASSWORD);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('nav button').nth(2).click();
 await page.waitForResponse(r=>r.url().endsWith('/api/dot/posts')&&r.status()===200);
 await page.locator('.result-card').first().waitFor();
 const count=await page.locator('.result-card').count();
 await page.screenshot({path:'C:/FaberLab/tmp/unified-posts.png',fullPage:true});
 await page.locator('.result-card:has(.status.review)').first().click();
 await page.getByRole('button',{name:'Предпросмотр',exact:true}).click();
 await page.locator('.preview-panel').waitFor();
 console.log(JSON.stringify({posts:count,preview:true,errors}));
} finally {await browser.close();}

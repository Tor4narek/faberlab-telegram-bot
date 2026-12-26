import { chromium } from 'playwright-core';
import chromiumBinary from '@sparticuz/chromium';
import { assertPublicUrl, safeFetchResource } from './safe-fetch.mjs';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { defaultCoverTemplate, coverTemplateById, coverFrame } from './cover-templates.mjs';

const coverDirectory = process.env.COVER_DIRECTORY || resolve(dirname(fileURLToPath(import.meta.url)), '../cover');

async function browserExecutable() {
  if (process.env.BROWSER_PATH) return process.env.BROWSER_PATH;
  if (process.env.VERCEL || process.platform === 'linux') return chromiumBinary.executablePath();
  return 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
}

// Next can load this module in several route bundles in the same process.
const queueKey = Symbol.for('faberlab.cover.queue');
export function renderCover(options) {
  const previous = globalThis[queueKey] ?? Promise.resolve();
  const result = previous.then(() => renderOne(options));
  globalThis[queueKey] = result.then(() => undefined, () => undefined);
  return result;
}

async function renderOne({ title, toolName, toolUrl, screenshot: suppliedScreenshot, templateId, frame, screenshotEnabled = process.env.ENABLE_AUTOMATIC_SCREENSHOTS === '1' }) {
  console.info('cover: resolving chromium');
  const executablePath = await browserExecutable();
  console.info('cover: launching chromium');
  const browser = await chromium.launch({ executablePath, headless: true, args: process.env.VERCEL ? chromiumBinary.args : ['--no-sandbox'], timeout: 15000 });
  console.info('cover: chromium ready');
  let screenshot = suppliedScreenshot ?? null;
  let screenshotError = null;
  try {
    if (!screenshot && screenshotEnabled) {
      try {
        console.info('cover: loading tool page');
        await assertPublicUrl(toolUrl);
        const context = await browser.newContext({ viewport: { width: 1440, height: 980 }, deviceScaleFactor: 1, serviceWorkers: 'block', proxy: { server: 'http://127.0.0.1:9' } });
        const page = await context.newPage();
        let requests = 0;
        await page.route('**/*', async (route) => {
          try {
            if (++requests > 100) return route.abort();
            if (route.request().method() !== 'GET') return route.abort();
            const resource = await safeFetchResource(route.request().url());
            await route.fulfill(resource);
          } catch { await route.abort(); }
        });
        await page.goto(toolUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
        await page.waitForTimeout(800);
        screenshot = await page.screenshot({ type: 'png', animations: 'disabled', timeout: 10000 });
        console.info('cover: tool screenshot ready');
        // Closing the intercepted context can wait on unfinished third-party
        // requests; the shared browser is closed after the cover is captured.
      } catch (error) { screenshotError = String(error.message).slice(0, 250); }
    } else if (!screenshot) screenshotError = 'Автоматические скриншоты отключены';
    console.info('cover: creating template page');
    const template=coverTemplateById(templateId)||defaultCoverTemplate;
    const coverPage = await browser.newPage({ viewport: { width:template.width, height:template.height }, deviceScaleFactor: 1 });
    console.info('cover: rendering template');
    const url = pathToFileURL(resolve(coverDirectory,template.page));
    url.searchParams.set('title', title);
    url.searchParams.set('tool', toolName);
    await coverPage.goto(url.href);
    await coverPage.evaluate(value=>window.faberCover.setFrame(value),coverFrame(frame));
    if (screenshot) {
      const base64 = Buffer.from(screenshot).toString('base64');
      await coverPage.evaluate(async (data) => {
        const image = document.getElementById('tool-screenshot');
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        document.getElementById('placeholder').hidden = true;
        image.hidden = false;
      }, base64);
    } else {
      // The reference frame's "insert screenshot" instruction is editor-only;
      // a published fallback has a clean branded panel.
      await coverPage.evaluate(() => {
        const card = document.querySelector('.placeholder-card');
        if (card) card.remove();
      });
    }
    await coverPage.evaluate(() => document.fonts.ready);
    const png = await coverPage.locator('#cover').screenshot({ type: 'png' });
    console.info('cover: png ready');
    await coverPage.close();
    return { png, fallback: !screenshot, screenshotError };
  } finally { await browser.close(); }
}

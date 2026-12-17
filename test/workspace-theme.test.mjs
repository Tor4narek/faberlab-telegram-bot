import test from 'node:test';
import assert from 'node:assert/strict';
import { telegramThemeFromHash, workspaceTheme } from '../lib/workspace-theme.mjs';

test('Workspace follows Telegram or the explicit Mini App theme',()=>{
  assert.equal(telegramThemeFromHash(''),null);
  assert.equal(telegramThemeFromHash('#tgWebAppData=test&tgWebAppColorScheme=light'),'light');
  const hash='#tgWebAppData=test&tgWebAppThemeParams='+encodeURIComponent(JSON.stringify({bg_color:'#101010'}));
  assert.equal(telegramThemeFromHash(hash),'dark');
  assert.equal(workspaceTheme('auto','light'),'light');
  assert.equal(workspaceTheme('dark','light'),'dark');
  assert.equal(workspaceTheme('light','dark'),'light');
});

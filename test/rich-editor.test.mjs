import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlock, compileBlocks, importMarkdown, exportMarkdown } from '../lib/post-blocks.mjs';
import { telegramRichBlocks } from '../lib/post-document.mjs';
import { mapPoint, mapCoordinates, mapTiles } from '../lib/map-viewport.mjs';
import { tableRects, tableSelection, mergeTableCells, splitTableCell, changeTableLine } from '../lib/table-grid.mjs';

test('Rich buttons and table alignment survive Telegram conversion', () => {
  const buttons = { ...createBlock('buttons'), align: 'center', buttons: [
    { text: 'Открыть', url: 'https://example.com', style: 'primary', icon: { text: '✨', customId: '12345' } },
    { text: 'Копировать', url: '', action: 'copy', copyText: 'Код', style: 'success' }
  ] };
  const table = createBlock('table');
  table.rows[0][0] = { text: 'Заголовок', header: true, align: 'right', valign: 'middle' };
  const plan = compileBlocks({ version: 2, blocks: [buttons, table] });
  assert.deepEqual(plan.errors, []);
  const [wireButtons, wireTable] = telegramRichBlocks(plan.blocks);
  assert.equal(wireButtons.align, 'center');
  assert.deepEqual(wireButtons.buttons[0], {
    text: [{ type: 'custom_emoji', custom_emoji_id: '12345', alternative_text: '✨' }, ' Открыть'],
    style: 'primary', url: 'https://example.com/'
  });
  assert.deepEqual(wireButtons.buttons[1], { text: 'Копировать', style: 'success', copy_text: { text: 'Код' } });
  assert.equal(wireTable.cells[0][0].valign, 'middle');
  assert.equal(wireTable.cells[0][0].align, 'right');
});

test('Map viewport round trips coordinates and wraps tiles across the date line', () => {
  const point = mapPoint(55.7558, 37.6176, 12);
  assert.deepEqual(mapCoordinates(point.x, point.y, 12), { latitude: 55.7558, longitude: 37.6176 });
  const tiles = mapTiles(0, 179.99, 2, 640, 360);
  assert.ok(tiles.some(tile => tile.x === 0));
  assert.ok(tiles.every(tile => tile.x >= 0 && tile.x < 4 && tile.y >= 0 && tile.y < 4));
  assert.deepEqual(mapTiles(NaN, 0, 2, 640, 360), []);
});

test('Merged cells survive editing and compile to Telegram spans', () => {
  const table=createBlock('table');
  table.rows[0][0].text='Первый';
  table.rows[1][1].text='Последний';
  const merged=mergeTableCells(table.rows,[0,0],[1,1]);
  assert.equal(merged[0][0].colspan,2);
  assert.equal(merged[0][0].rowspan,2);
  assert.equal(tableRects(merged).length,1);
  assert.equal(tableSelection(merged,[0,0],[1,0]).right,2);
  const plan=compileBlocks({version:2,blocks:[{...table,rows:merged}]});
  const document={version:2,blocks:[{...table,rows:merged}]};
  assert.deepEqual(importMarkdown(exportMarkdown(document)),document);
  assert.equal(plan.blocks[0].cells[0][0].colspan,2);
  assert.equal(plan.blocks[0].cells[0][0].rowspan,2);
  assert.deepEqual(plan.blocks[0].cells[1],[]);
  const inserted=changeTableLine(merged,'row',1);
  assert.equal(inserted[0][0].rowspan,3);
  const deleted=changeTableLine(inserted,'col',0,true);
  assert.equal(deleted[0][0].rowspan,3);
  assert.equal(deleted[0][0].colspan,undefined);
  assert.equal(tableRects(splitTableCell(deleted,0,0)).length,3);
  assert.throws(()=>tableRects([[{text:'',colspan:2}]]));
});

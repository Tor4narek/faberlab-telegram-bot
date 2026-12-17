import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalTimeZone, zonedDateTime, localDateTime } from '../lib/time-zone.mjs';
import { parseTelegramPostReference, telegramPostLink } from '../lib/telegram-post-link.mjs';

test('Schedule time preserves the chosen zone and rejects invalid or ambiguous wall times',()=>{
  assert.equal(canonicalTimeZone(' Europe/Moscow '),'Europe/Moscow');
  assert.equal(zonedDateTime('2027-01-15T12:30','Asia/Yekaterinburg'),'2027-01-15T07:30:00.000Z');
  assert.equal(localDateTime(new Date('2027-01-15T07:30:00Z'),'Asia/Yekaterinburg'),'2027-01-15T12:30');
  assert.throws(()=>canonicalTimeZone('No/Such_Zone'));
  assert.throws(()=>zonedDateTime('2027-02-31T12:00','UTC'));
  assert.throws(()=>zonedDateTime('2027-03-14T02:30','America/New_York'));
  assert.throws(()=>zonedDateTime('2027-11-07T01:30','America/New_York'),/дважды/);
});

test('Telegram message references are restricted to valid links and matching channels',()=>{
  assert.deepEqual(parseTelegramPostReference('https://t.me/s/FaberLab/42?single'),{messageId:'42',channel:'@faberlab'});
  assert.deepEqual(parseTelegramPostReference('https://t.me/c/12345/42'),{messageId:'42',channel:'-10012345'});
  assert.equal(telegramPostLink('telegram:-10012345','42'),'https://t.me/c/12345/42');
  assert.equal(telegramPostLink('telegram:@FaberLab','42'),'https://t.me/faberlab/42');
  assert.equal(telegramPostLink('telegram:@faberlab','https://t.me/otherchannel/42'),null);
  for(const reference of ['0','https://example.com/faberlab/42','https://t.me/faberlab/42?comment=7','https://t.me/c/123/0'])
    assert.equal(parseTelegramPostReference(reference),null);
});

// npm run browser : drives the page in installed Chrome, checks it, saves shots/.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { server } from './serve.js';

const SHOTS = fileURLToPath(new URL('../shots/', import.meta.url)); fs.mkdirSync(SHOTS, { recursive: true });
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
const URL_ = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
const hasAudio = fs.existsSync(new URL('../docs/audio/audio.json', import.meta.url)); const results = [];
async function scene(name, size, fn, motion = 'no-preference') {
  for (const [tag, width, height] of size) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: motion }); const errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && (hasAudio || !/404/.test(m.text()))) errors.push(m.text()); });
    page.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(URL_)) errors.push(`outside request ${r.url()}`); });
    try {
      await page.goto(URL_); await page.waitForSelector('#picks button');
      await fn(page, (f, o = {}) => page.screenshot({ path: `${SHOTS}${tag}-${f}.png`, ...o }));
      assert.equal(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - innerWidth)), 0, 'sideways scroll'); assert.deepEqual(errors, []);
      results.push(`ok    ${tag}: ${name}`);
    } catch (e) { results.push(`FAIL  ${tag}: ${name}: ${e.message.split('\n').slice(0, 5).join(' ')}`); process.exitCode = 1; } finally { await page.close(); }
  }
}
const D = ['desktop', 1360, 900]; const P = ['phone', 375, 812]; const T = ['tablet', 820, 1100];
const type = async (p, t) => { await p.fill('#words', t); await p.press('#words', 'Enter'); };
await Promise.all([
  scene('something moves within 3 seconds of loading', [D, P], async (p, shot) => { await p.waitForSelector('.turn.agent', { timeout: 3000 }); await p.waitForTimeout(400); await shot('1-first-screen'); await shot('5-whole-page', { fullPage: true }); }),
  scene('tablet layout', [T], async (p, shot) => { await p.waitForSelector('.turn.agent'); await shot('1-first-screen', { fullPage: true }); }),
  scene('play, pause, resume, stop', [D, P], async (p, shot) => {
    await p.click('#play'); await p.waitForFunction(() => document.querySelectorAll('.turn').length >= 2, null, { timeout: 20000 });
    if (await p.evaluate(() => innerWidth < 760)) { await p.waitForTimeout(900); const top = await p.evaluate(() => document.getElementById('call').getBoundingClientRect().top); assert.ok(top > -5 && top < 60, `call panel is on screen, top ${top}`); }
    await p.click('#pause'); const a = await p.textContent('#time'); await p.waitForTimeout(1300); assert.equal(await p.textContent('#time'), a); assert.equal(await p.textContent('#status'), 'Paused');
    await p.click('#pause'); await p.waitForFunction((t) => document.getElementById('time').textContent !== t, a); 
    await p.waitForFunction(() => /418 Larch/.test(document.getElementById('ticket').textContent), null, { timeout: 45000 }); await shot('2-night-call');
    await p.click('#stop'); assert.equal(await p.locator('#log .turn').count(), 0); assert.ok(await p.isDisabled('#pause'));
  }),
  ...[['night-burst', /Saved J401/], ['tune-up', /Saved J401/], ['person', /Put through/]].map(([id, stamp]) => scene(`${id} plays to the end`, [D], async (p, shot) => {
    await p.click(`#picks [data-id="${id}"]`); if (hasAudio) assert.ok(await p.evaluate(() => window.__demo.player.voiced), 'every line has its voice');
    await p.waitForSelector('#log .over', { timeout: 110000 });
    assert.match(await p.textContent('#ticket .stamp'), stamp); await shot(`3-end-${id}`);
  })),
  scene('typed gas call', [D, P], async (p, shot) => {
    await p.click('#chips button:has-text("gas")'); await p.waitForSelector('#log2 .safety'); assert.match(await p.textContent('#ticket2'), /Luis alerted/); await p.waitForTimeout(700); await shot('4-gas');
    await type(p, '12 Alder Court'); assert.match(await p.textContent('#status2'), /ended/); assert.match(await p.textContent('#ticket2'), /12 Alder Court/);
  }),
  scene('typed booking, every chip, time switch, start over', [D, P], async (p) => {
    for (const b of await p.locator('#chips button').all()) { await b.click(); assert.equal(await p.locator('#log2 .turn.caller').count(), 1); }
    await p.click('[data-when=day]'); assert.equal(await p.textContent('#clock2'), '10:15 AM');
    for (const l of ['my faucet is broken', 'the first one', '12 Alder Court', 'Dana Whitfield', '202 555 0142']) await type(p, l);
    assert.match(await p.textContent('#ticket2'), /Not saved yet/); await type(p, 'yes'); assert.match(await p.textContent('#ticket2'), /Saved J401/);
    await p.click('#again'); assert.match(await p.textContent('#ticket2'), /Blank/); await p.click('[data-when=night]'); assert.equal(await p.textContent('#clock2'), '9:40 PM');
  }),
  scene('reduced motion: waits for the visitor', [P], async (p) => { assert.equal(await p.textContent('#status'), 'Ready'); await p.click('#play'); await p.waitForSelector('.turn'); }, 'reduce'),
]);
await browser.close(); server.closeAllConnections(); server.close();
console.log(results.sort().join('\n'), `\naudio.json present: ${hasAudio}`);

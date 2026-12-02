import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import Flowchart from 'xiaodao-flowchart';

const engines = { chromium, firefox, webkit };
const engineName = process.env.BROWSER_ENGINE ?? 'chromium';
let browser;
before(async () => {
  browser = await engines[engineName].launch({
    executablePath: process.env.BROWSER_EXECUTABLE,
    ...(engineName === 'chromium' && process.platform === 'win32' ? { chromiumSandbox: true } : {}),
  });
});
after(async () => browser?.close());

const node = (id, x = 0, y = 0) => ({ id, type: 'rectangle', label: id, x, y, width: 90, height: 60 });
const one = { nodes: [node('A')], edges: [] };
const edge = { id: 'AB', sourceNodeId: 'A', sourceAnchor: 'right', targetNodeId: 'B', targetAnchor: 'left' };
const two = { nodes: [node('A'), node('B', 330)], edges: [edge] };
const shape = (p, id = 'A', i = 0) => p.locator(`#fc${i} [data-node-id="${id}"] rect`).first();
const graph = (p, i = 0) => p.evaluate(i => window.models[i].value, i);
const tick = p => p.evaluate(() => Vue.nextTick());
async function center(locator) {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2 };
}
async function mount(t, docs = [one], options = {}) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  t.after(() => p.close());
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  t.after(() => assert.deepEqual(errors, []));
  const html = options.hydrate ? await renderToString(createSSRApp({ render: () => h('div', docs.map((modelValue, i) =>
    h(Flowchart, { id: 'fc' + i, modelValue, width: 650, height: 330, locale: 'en-US', idPrefix: options.idPrefix }))) })) : '';
  await p.setContent('<form><input id="host" value="host"><div id="mount">' + html + '</div></form>');
  await p.addScriptTag({ path: resolve('node_modules/vue/dist/vue.global.prod.js') });
  await p.addScriptTag({ path: resolve('dist/xiaodao-flowchart.umd.cjs') });
  await p.addStyleTag({ path: resolve('dist/xiaodao-flowchart.css') });
  await p.evaluate(async ({ docs, options }) => {
    const { ref, h, nextTick } = Vue;
    window.models = docs.map(doc => ref(doc));
    window.events = [];
    window.editable = ref(true);
    window.docKey = ref(options.documentKey);
    window.submits = 0;
    document.querySelector('form').addEventListener('submit', e => { e.preventDefault(); window.submits++; });
    const makeApp = options.hydrate ? Vue.createSSRApp : Vue.createApp;
    makeApp({ render: () => h('div', models.map((model, i) => h(XiaodaoFlowchart.default, {
      id: 'fc' + i, modelValue: model.value, documentKey: docKey.value, editable: editable.value,
      locale: 'en-US', width: 650, height: 330, mobile: options.mobile ?? false, idPrefix: options.idPrefix,
      'onUpdate:modelValue': v => { events.push(['update', i]); model.value = v; },
      onNodeSelect: id => events.push(['node', id]), onEdgeSelect: id => events.push(['edge', id]),
    }))) }).mount('#mount');
    await nextTick(); await nextTick();
  }, { docs, options });
  return p;
}

// Exercise the browser clipboard event contract without overwriting the user's clipboard.
async function clipboard(p, selector, type, values = {}) {
  return p.evaluate(({selector, type, values}) => {
    const event = new Event(type, {bubbles: true, cancelable: true});
    const store = new Map(Object.entries(values));
    Object.defineProperty(event, 'clipboardData', {value: {
      setData: (k, v) => store.set(k, v), getData: k => store.get(k) ?? '',
    }});
    document.querySelector(selector).dispatchEvent(event);
    return { prevented: event.defaultPrevented, data: Object.fromEntries(store) };
  }, {selector, type, values});
}

test('keyboard and form actions stay inside the active diagram', async t => {
  const p = await mount(t, [one, one]);
  await shape(p).click(); await shape(p, 'A', 1).click();
  await p.locator('#host').focus(); await p.keyboard.press('Backspace');
  assert.equal((await clipboard(p, '#host', 'paste', {'text/plain': 'host'})).prevented, false);
  assert.equal((await graph(p)).nodes.length, 1); assert.equal((await graph(p, 1)).nodes.length, 1);
  await p.locator('#fc0 button[title="Zoom in"]').click();
  await p.locator('#fc0 .color-btn').nth(1).click();
  assert.equal(await p.evaluate(() => submits), 0);
  await p.locator('#fc1').focus(); await p.keyboard.press('Delete');
  assert.equal((await graph(p)).nodes.length, 1); assert.equal((await graph(p, 1)).nodes.length, 0);
});

test('inline editor keeps its caret, native clipboard and composition', async t => {
  const p = await mount(t);
  await shape(p).dblclick();
  const input = p.locator('textarea');
  await input.fill('draft');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await input.evaluate(el => el.selectionStart), 4);
  assert.equal((await graph(p)).nodes[0].x, 0);
  assert.equal((await clipboard(p, 'textarea', 'paste', {'text/plain':'external'})).prevented, false);
  await input.dispatchEvent('keydown', {key:'Enter', isComposing:true, bubbles:true, cancelable:true});
  assert.equal(await input.count(), 1);
  await p.keyboard.press('Enter');
  assert.equal((await graph(p)).nodes[0].label, 'draft');
  await shape(p).dblclick(); await input.fill('first'); await input.press('End');
  await input.press('Shift+Enter'); await input.press('x');
  assert.equal(await input.inputValue(), 'first\nx');
  await input.press('Escape');
  assert.equal((await graph(p)).nodes[0].label, 'draft');
});

test('a drag is one undo step and Escape cancels a pending drawing', async t => {
  const p = await mount(t);
  const a = await center(shape(p));
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 120, a.y, {steps:8}); await p.mouse.up();
  assert.equal((await graph(p)).nodes[0].x, 120);
  await p.keyboard.press('Control+z'); assert.equal((await graph(p)).nodes[0].x, 0);
  await p.keyboard.press('Control+Shift+z'); assert.equal((await graph(p)).nodes[0].x, 120);
  await p.keyboard.down('Shift'); await p.mouse.move(215,85); await p.mouse.down(); await p.mouse.move(295,145);
  await p.keyboard.press('Escape'); await p.mouse.up(); await p.keyboard.up('Shift');
  assert.equal((await graph(p)).freeLines?.length ?? 0, 0);
});

test('copy/cut tracks the system payload, validates endpoints, and pastes full text once at center', async t => {
  const p = await mount(t, [two]);
  const path = p.locator('.edge-path');
  const pt = await path.evaluate(el => {
    const point = el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());
    return [point.x, point.y];
  });
  await p.mouse.click(...pt);
  assert.deepEqual(await p.evaluate(() => events.filter(e => e[0] === 'edge')), [['edge','AB']]);
  const saved = (await clipboard(p, '#fc0', 'copy')).data;
  await clipboard(p, '#fc0', 'paste', saved);
  assert.equal((await graph(p)).edges.length, 1);
  await shape(p).click(); await p.keyboard.press('Delete');
  await clipboard(p, '#fc0', 'paste', saved);
  assert.equal((await graph(p)).edges.length, 0);
  assert.equal(await p.getByRole('status').count(), 1);
  await shape(p, 'B').click();
  const cut = await clipboard(p, '#fc0', 'cut');
  assert.equal((await graph(p)).nodes.length, 0);
  await clipboard(p, '#fc0', 'paste', cut.data);
  assert.equal((await graph(p)).nodes[0].label, 'B');
  await p.keyboard.press('Control+z');
  assert.equal((await graph(p)).nodes.length, 0);
  assert.deepEqual(await p.evaluate(() => events.filter(e => e[0] === 'node').at(-1)), ['node',null]);
  await p.keyboard.press('Control+y');
  assert.equal((await graph(p)).nodes[0].label, 'B');
  const count = await p.evaluate(() => events.filter(e => e[0] === 'update').length);
  const text = '  ' + '内容'.repeat(90) + '\nTail ';
  await clipboard(p, '#fc0', 'paste', {'text/plain':text});
  const pasted = (await graph(p)).nodes.at(-1);
  assert.equal(pasted.label, text);
  assert.equal(await p.evaluate(() => events.filter(e => e[0] === 'update').length), count + 1);
  const pos = await center(shape(p, pasted.id)), mid = await center(p.locator('.canvas-wrapper'));
  assert.ok(Math.abs(pos.x - mid.x) < 1 && Math.abs(pos.y - mid.y) < 1);
});

test('a replacement document clears stale selection and history while host in-place updates synchronize', async t => {
  const p = await mount(t);
  await shape(p).click(); await p.keyboard.press('ArrowRight');
  await p.evaluate(() => { window.held = models[0].value.nodes[0]; models[0].value.nodes[0].label = 'external'; });
  assert.equal(await p.locator('foreignObject div').textContent(), 'external');
  await p.keyboard.press('Control+z');
  assert.equal((await graph(p)).nodes[0].label, 'A');
  await p.evaluate(() => { models[0].value = JSON.parse(JSON.stringify(models[0].value)); });
  assert.equal(await p.locator('.flowchart-node.selected').count(), 0);
  assert.equal(await p.getByTitle('Redo').isDisabled(), true);
  await p.mouse.click(230,90);
  await shape(p).click(); await p.keyboard.press('ArrowRight');
  await p.evaluate(() => { models[0].value = { nodes: [{...models[0].value.nodes[0],id:'other',label:'other'}],edges:[] }; });
  assert.equal(await p.locator('.flowchart-node.selected').count(), 0);
  assert.equal(await p.locator('[title="Undo"]').isDisabled(), true);
  assert.deepEqual(await p.evaluate(() => events.filter(e => e[0] === 'node').at(-1)), ['node',null]);
});

test('scoped SVG definitions, SSR hydration, accessible insertion and pointer controls', async t => {
  const p = await mount(t, [one, one], { hydrate: true });
  const ids = await p.locator('defs [id]').evaluateAll(els => els.map(e => e.id));
  assert.equal(ids.length, new Set(ids).size); assert.ok(ids.length >= 8);
  await p.locator('#fc0').getByRole('button', {name:'Rectangle', exact:true}).focus();
  await p.keyboard.press('Enter'); await p.keyboard.press('ArrowRight');
  assert.equal((await graph(p)).nodes.length, 2);
  assert.equal(await p.locator('#fc0 .flowchart-node.selected').count(), 1);
  const world = p.locator('#fc0 .flowchart-svg > g').first();
  const initial = await world.getAttribute('transform');
  await p.mouse.move(240,85); await p.mouse.down({button:'right'}); await p.mouse.move(300,115); await p.mouse.up({button:'right'});
  assert.notEqual(await world.getAttribute('transform'), initial);
  await p.evaluate(() => { editable.value = false; });
  await p.locator('#fc0').focus(); await p.keyboard.press('Delete');
  assert.equal((await graph(p)).nodes.length, 2);
  assert.equal(await p.locator('#fc0 .sidebar-item').count(), 0);
  await p.evaluate(() => { editable.value = true; }); await tick(p);
  assert.equal(await p.locator('#fc0 [title="Undo"]').isEnabled(), true);
});

test('a long drag preserves earlier history and redo', async t => {
  const p = await mount(t);
  await shape(p).click(); await p.keyboard.press('ArrowRight');
  // A click on empty space ends the preceding click sequence.
  await p.mouse.click(230,90);
  const a = await center(shape(p));
  await p.mouse.move(a.x,a.y); await p.mouse.down();
  for (let i=0;i<55;i++) {
    await p.mouse.move(a.x + (i%2 ? 30 : 60),a.y);
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  }
  await p.mouse.up();
  assert.equal((await graph(p)).nodes[0].x,75);
  await p.keyboard.press('Control+z'); assert.equal((await graph(p)).nodes[0].x,15);
  await p.keyboard.press('Control+z'); assert.equal((await graph(p)).nodes[0].x,0);
  await p.keyboard.press('Control+y'); await p.keyboard.press('Control+y');
  assert.equal((await graph(p)).nodes[0].x,75);
});

test('zoomed-out template drop, free-line reset and explicit text color', async t => {
  const p = await mount(t, [{nodes:[], edges:[],freeLines:[{id:'L',x1:3000,y1:2500,x2:3100,y2:2500}]}]);
  await p.getByTitle('Reset view').click();
  const line = await center(p.locator('[data-freeline-id="L"] line').last());
  const canvas = await center(p.locator('.canvas-wrapper'));
  assert.ok(Math.abs(line.x-canvas.x)<1 && Math.abs(line.y-canvas.y)<1);
  await p.getByTitle('Zoom out').evaluate(el => { for(let i=0;i<45;i++) el.click(); });
  await p.locator('.canvas-wrapper').evaluate(async el => {
    const zoom = document.querySelector('[title="Zoom in"]');
    for (let i = 0; i <= 60; i++) {
      const e = new MouseEvent('drop', {clientX:300,clientY:120,bubbles:true,cancelable:true});
      Object.defineProperty(e,'dataTransfer',{value:{getData:k=>k==='application/x-flowchart-node-type'?'text':''}});
      el.dispatchEvent(e);
      zoom.click();
      await Vue.nextTick();
    }
  });
  assert.equal((await graph(p)).nodes.length, 61);
  assert.ok((await graph(p)).nodes.every(n => n.width === 200 && n.height === 40));
  await p.evaluate(() => {models[0].value.nodes[0].style = {backgroundColor:'white',textColor:'#AA0000'};});
  const text = p.locator('foreignObject div').first();
  assert.equal(await text.evaluate(el=>getComputedStyle(el).color), 'rgb(170, 0, 0)');
  for (const [background, expected] of [['white','rgb(0, 0, 0)'],
    ['unknown-color'.repeat(100), 'rgb(0, 0, 0)'], ['hsl(0, 0%, 5%)','rgb(255, 255, 255)'],
    ['rgba(0, 0, 0, 0.1)','rgb(0, 0, 0)']]) {
    await p.evaluate(backgroundColor => {models[0].value.nodes[0].style = {backgroundColor};}, background);
    assert.equal(await text.evaluate(el => getComputedStyle(el).color), expected);
  }
});

test('nearest anchor feedback commits at the same point and new obstacles invalidate cached routes', async t => {
  const p = await mount(t, [{ nodes: two.nodes, edges: [] }]);
  await shape(p).click();
  const from = await center(p.locator('[data-node-id="A"] [data-anchor="right"]'));
  const to = await center(shape(p, 'B'));
  await p.mouse.move(from.x, from.y); await p.mouse.down(); await p.mouse.move(to.x - 55, to.y + 22);
  await p.waitForFunction(() => Number(document.querySelector('[data-node-id="B"] [data-anchor="left"]')?.getAttribute('r')) > 5);
  await p.mouse.up();
  const e = (await graph(p)).edges[0];
  assert.deepEqual([e.sourceNodeId, e.sourceAnchor, e.targetNodeId, e.targetAnchor], ['A','right','B','left']);
  const path = p.locator('.edge-path');
  const straight = await path.getAttribute('d');
  await p.evaluate(() => {
    models[0].value.nodes.push({ id:'obstacle',type:'rectangle',label:'O',x:140,y:150,width:90,height:60 });
    models[0].value.edges[0].label = 'route';
  });
  assert.equal(await path.getAttribute('d'), straight);
  await p.evaluate(() => { models[0].value.nodes.at(-1).y = 0; });
  const detour = await path.getAttribute('d');
  assert.notEqual(detour, straight);
  const label = p.locator('.flowchart-edge text');
  const y = Number(await label.getAttribute('y'));
  assert.ok(y <= 0 || y >= 60);
  await p.evaluate(() => { models[0].value.nodes.at(-1).y = 150; });
  assert.equal(await path.getAttribute('d'), straight);
});

test('multi-pointer moves cannot hijack a captured drag, and cancelling restores its starting state', async t => {
  const p = await mount(t);
  const start = await center(shape(p));
  await p.mouse.move(start.x,start.y); await p.mouse.down();
  await p.mouse.move(start.x + 60,start.y);
  await p.waitForFunction(() => models[0].value.nodes[0].x === 60);
  const svg = p.locator('.flowchart-svg');
  for (const type of ['pointerdown','pointermove','pointerup','pointercancel']) {
    await svg.dispatchEvent(type, {pointerId:999,pointerType:'touch',button:0,clientX:210,clientY:70,bubbles:true});
  }
  await p.mouse.move(start.x+90,start.y);
  await p.waitForFunction(() => models[0].value.nodes[0].x === 90);
  await p.keyboard.press('Escape'); await p.mouse.up();
  assert.equal((await graph(p)).nodes[0].x,0);
  assert.equal(await p.getByTitle('Undo').isDisabled(),true);
});

test('resize and free-line move each undo as one operation', async t => {
  const p = await mount(t,[{...one,freeLines:[{id:'line',x1:0,y1:105,x2:90,y2:105}]}]);
  await shape(p).click();
  const handle = await center(p.locator('[data-handle-id="middle-right"]'));
  await p.mouse.move(handle.x,handle.y); await p.mouse.down(); await p.mouse.move(handle.x+60,handle.y,{steps:5}); await p.mouse.up();
  assert.equal((await graph(p)).nodes[0].width,150);
  await p.keyboard.press('Control+z'); assert.equal((await graph(p)).nodes[0].width,90);
  const line = await center(p.locator('[data-freeline-id="line"] line').last());
  await p.mouse.move(line.x,line.y); await p.mouse.down(); await p.mouse.move(line.x+60,line.y,{steps:5}); await p.mouse.up();
  assert.equal((await graph(p)).freeLines[0].x1,60);
  await p.keyboard.press('Control+z'); assert.equal((await graph(p)).freeLines[0].x1,0);
});

test('document key separates equal-ID documents, fit covers far objects and legacy nodes remain editable', async t => {
  const p = await mount(t, [{nodes:[{...node('A'),type:'text',height:0}],edges:[]}], {documentKey:'first'});
  assert.ok(Number(await shape(p).getAttribute('height')) > 0);
  await shape(p).click(); await p.keyboard.press('ArrowRight');
  await p.evaluate(() => { models[0].value={...models[0].value,nodes:[{...models[0].value.nodes[0],label:'replacement'}]}; });
  assert.equal(await p.getByTitle('Undo').isEnabled(),true);
  await p.evaluate(() => { docKey.value='second'; });
  assert.equal(await p.getByTitle('Undo').isDisabled(),true);
  assert.equal(await p.locator('.flowchart-node.selected').count(),0);
  await p.evaluate(() => { models[0].value.freeLines=[{id:'far',x1:1000,y1:900,x2:1200,y2:950}]; });
  await p.getByTitle('Fit diagram').click();
  const world = p.locator('.canvas-wrapper');
  const box = await world.boundingBox();
  for (const object of [shape(p),p.locator('[data-freeline-id="far"] line').last()]) {
    const r = await object.boundingBox();
    assert.ok(r.x>=box.x && r.y>=box.y && r.x+r.width<=box.x+box.width+1 && r.y+r.height<=box.y+box.height+1);
  }
});

test('fit keeps outward-facing routed edges and their labels inside the viewport', async t => {
  const nodes = [node('A'), node('B',150)];
  const edges = [{...edge, sourceAnchor:'left', targetAnchor:'right', label:'Outside the nodes'}];
  const p = await mount(t, [{nodes,edges}]);
  await p.getByTitle('Fit diagram').click();
  const viewport = await p.locator('.canvas-wrapper').boundingBox();
  for (const locator of [p.locator('.edge-path'), p.locator('.flowchart-edge text')]) {
    const box = await locator.boundingBox();
    assert.ok(box.x >= viewport.x && box.x + box.width <= viewport.x + viewport.width + 1);
    assert.ok(box.y >= viewport.y && box.y + box.height <= viewport.y + viewport.height + 1);
  }
});

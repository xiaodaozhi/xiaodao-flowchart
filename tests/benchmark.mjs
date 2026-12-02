// Run after npm run build. All timings exclude the browser's next paint.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { computeOrthogonalWaypoints } from '../src/components/flowchart/utils/edgeRouting.ts';

function stats(times) {
  const sorted = times.slice(2).sort((a, b) => a - b);
  const round = n => +n.toFixed(3);
  return { medianMs: round(sorted[3]), minMs: round(sorted[0]), maxMs: round(sorted[6]) };
}

const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE,
  chromiumSandbox: process.platform === 'win32' });
console.log('Browser', browser.version());
try {
  for (const [count, connected] of [[50,true], [150,true], [300,true], [300,false]]) {
    const page = await browser.newPage({viewport:{width:1280,height:900}});
    await page.setContent('<input><div id="mount"></div>');
    await page.addScriptTag({path:resolve('node_modules/vue/dist/vue.global.prod.js')});
    await page.addScriptTag({path:resolve('dist/xiaodao-flowchart.umd.cjs')});
    await page.addStyleTag({path:resolve('dist/xiaodao-flowchart.css')});
    const times = await page.evaluate(async ({count, connected}) => {
      const nodes = Array.from({length:count}, (_, i) => ({
        id:'n'+i, type:'rectangle', x:i*210, y:0, width:90, height:60, label:'n'+i,
      }));
      const edges = connected ? nodes.slice(1).map((n,i) => ({
        id:'e'+i,sourceNodeId:nodes[i].id,sourceAnchor:'right',targetNodeId:n.id,targetAnchor:'left',
      })) : [];
      const model = Vue.ref({nodes, edges});
      let updates = 0;
      Vue.createApp({render:()=>Vue.h(XiaodaoFlowchart.FlowchartContainer,{
        id:'diagram',modelValue:model.value,width:650,height:330,locale:'en-US',
        'onUpdate:modelValue': v=>{updates++;model.value=v;},
      })}).mount('#mount');
      await Vue.nextTick(); await Vue.nextTick();
      const selected = nodes[Math.floor(count / 2)];
      const rect = document.querySelector('[data-node-id="' + selected.id + '"] > rect');
      rect.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:1}));
      await Vue.nextTick();
      const times = [];
      for (let i=0;i<9;i++) {
        const start = performance.now();
        document.querySelector('#diagram').dispatchEvent(new KeyboardEvent('keydown',{
          key:i%2?'ArrowLeft':'ArrowRight',bubbles:true,cancelable:true,
        }));
        await Vue.nextTick();
        times.push(performance.now()-start);
        if (Number(rect.getAttribute('x')) !== selected.x + (i%2 ? 0 : 15)) throw Error('Rendered node did not move');
      }
      if (updates !== 9) throw Error('Unexpected model updates: ' + updates);
      return times;
    }, {count,connected});
    console.log(JSON.stringify({nodes:count,edges:connected?count-1:0,...stats(times)}));
    await page.close();
  }
} finally {
  await browser.close();
}

const rect=(id,x,y,width,height)=>({id,type:'rectangle',x,y,width,height});
const source=rect('s',0,0,90,60), target=rect('t',1200,0,90,60);
for (const count of [0,10,25,50,75]) {
  const obstacles=Array.from({length:count},(_,i)=>i ? rect('o'+i,420+19*i,260+23*i,38,33) : rect('block',360,0,70,75));
  const times=[];
  for (let i=0;i<9;i++) {
    const start=performance.now();
    const route=computeOrthogonalWaypoints({x:90,y:30},'right',{x:1200,y:30},'left',
      [source,target,...obstacles],['s','t'],source,target);
    times.push(performance.now()-start);
    assert.ok(route.length >= (count ? 4 : 2));
  }
  console.log(JSON.stringify({obstacles:count,...stats(times)}));
}

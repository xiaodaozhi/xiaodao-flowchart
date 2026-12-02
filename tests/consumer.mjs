import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const version = process.argv[2] || require('vue/package.json').version;
const dir = mkdtempSync(join(tmpdir(), 'flowchart-consumer-'));
function npm(args, cwd) {
  return execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, encoding: 'utf8' });
}

try {
  npm(['pack', '--pack-destination', dir, '--silent'], process.cwd());
  const filename = readdirSync(dir).find(name => name.endsWith('.tgz'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  npm(['install', '--no-fund', '--no-audit', '--prefer-offline', '--ignore-scripts', './' + filename, 'vue@' + version], dir);
  writeFileSync(join(dir, 'use.ts'), `
    import { h } from 'vue';
    import Default, { FlowchartContainer, type FlowchartData } from 'xiaodao-flowchart';
    const modelValue: FlowchartData = { nodes: [], edges: [] };
    h(Default, { modelValue });
    h(FlowchartContainer, { onNodeSelect: (id: string | null) => id });
  `);
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--ignoreConfig', '--noEmit', '--strict',
    '--target', 'ESNext', '--module', 'ESNext', '--moduleResolution', 'bundler', 'use.ts'], { cwd: dir, stdio: 'inherit' });
  const probe = `
    import assert from 'node:assert/strict';
    import { createRequire } from 'node:module';
    import { h, createSSRApp } from 'vue';
    import { renderToString } from 'vue/server-renderer';
    import Default, { FlowchartContainer } from 'xiaodao-flowchart';
    const require = createRequire(import.meta.url);
    assert.equal(Default, FlowchartContainer);
    const cjs = require('xiaodao-flowchart');
    assert.equal(cjs.default, cjs.FlowchartContainer);
    assert.ok(require.resolve('xiaodao-flowchart/style.css').endsWith('.css'));
    assert.match(await renderToString(createSSRApp({ render: () => h(Default) })), /flowchart-svg/);
  `;
  writeFileSync(join(dir, 'probe.mjs'), probe);
  execFileSync(process.execPath, ['probe.mjs'], { cwd: dir, stdio: 'inherit' });
  console.log('Tarball imports, CSS, SSR and strict component types passed with Vue ' + version);
} finally {
  if (resolve(dir).startsWith(join(resolve(tmpdir()), 'flowchart-consumer-'))) rmSync(dir, {recursive:true, force:true});
}

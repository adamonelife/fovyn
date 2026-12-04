import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {test} from 'vitest';
import {gzipSync} from 'node:zlib';
import {evaluateInitialBudget,measureInitialBundle} from './measure-bundle.mjs';

test('counts entry, all modulepreloads and CSS once; excludes dynamic and external assets',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fovyn-bundle-fixture-'));
 mkdirSync(join(dir,'assets'));
 const files={'index-a.js':'import("./lazy.js");','shared-a.js':'export const shared=1;','index-a.css':'body{margin:0}','lazy.js':'export const lazy=2;'};
 Object.entries(files).forEach(([name,content])=>writeFileSync(join(dir,'assets',name),content));
 writeFileSync(join(dir,'index.html'),`<script type="module" src="/assets/index-a.js"></script><link href="/assets/shared-a.js" rel="modulepreload"><link rel="modulepreload" href="/assets/shared-a.js"><link rel="stylesheet" href="/assets/index-a.css"><link rel="icon" href="/assets/lazy.js"><script src="https://example.invalid/assets/remote.js"></script>`);
 const result=measureInitialBundle(dir);
 assert.deepEqual(result.assets.map(x=>x.name),['assets/index-a.css','assets/index-a.js','assets/shared-a.js']);
 assert.equal(result.javascript.gzipBytes,gzipSync(files['index-a.js']).length+gzipSync(files['shared-a.js']).length);
 assert.equal(result.css.rawBytes,files['index-a.css'].length);
 assert.equal(evaluateInitialBudget(result,{javascript:1,css:1000}).javascriptPassed,false);
 assert.equal(evaluateInitialBudget(result,{javascript:1,css:1000}).cssPassed,true);
});

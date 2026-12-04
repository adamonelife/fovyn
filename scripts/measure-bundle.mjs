import {readFileSync,realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

/** Count unique app JavaScript/CSS files linked by the real production HTML,
 * including modulepreload dependencies (not just the named entry chunk).
 * This is build transfer size, not a claim about browser/device latency. */
export function measureInitialBundle(dist='dist'){
 const directory=resolve(dist),html=readFileSync(resolve(directory,'index.html'),'utf8');
 const names=new Set();
 for(const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)){
  const attributes=Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*["']([^"']*)["']/g)].map(result=>[result[1].toLowerCase(),result[2]]));
  if(tag.toLowerCase().startsWith('<link')&&!['modulepreload','stylesheet'].includes(attributes.rel))continue;
  const url=attributes.src??attributes.href??'';
  const local=url.match(/^\.?\/?(assets\/[\w.-]+\.(?:js|css))(?:\?[^#]*)?$/);
  if(local)names.add(local[1]);
 }
 const assets=[...names].sort().map(name=>{const bytes=readFileSync(resolve(directory,name));return{name,rawBytes:bytes.length,gzipBytes:gzipSync(bytes).length};});
 if(!assets.some(asset=>asset.name.endsWith('.js')))throw new Error('No linked application JavaScript was found in production HTML.');
 const total=extension=>assets.filter(asset=>asset.name.endsWith(`.${extension}`)).reduce((sum,asset)=>({files:sum.files+1,rawBytes:sum.rawBytes+asset.rawBytes,gzipBytes:sum.gzipBytes+asset.gzipBytes}),{files:0,rawBytes:0,gzipBytes:0});
 return {method:'Unique JS/CSS links in index.html including modulepreload; gzipSync default compression',javascript:total('js'),css:total('css'),assets};
}

export function evaluateInitialBudget(result,{javascript=200_000,css=40_000}={}){
 return{javascriptLimit:javascript,cssLimit:css,javascriptPassed:result.javascript.gzipBytes<=javascript,cssPassed:result.css.gzipBytes<=css};
}

if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 const arguments_=process.argv.slice(2),directory=arguments_.find(value=>!value.startsWith('--'))??'dist';
 const result=measureInitialBundle(directory),budget=evaluateInitialBudget(result);
 console.log(JSON.stringify({...result,budget},null,2));
 if(arguments_.includes('--check')&&(!budget.javascriptPassed||!budget.cssPassed))process.exitCode=1;
}

import {normaliseBarcode} from '../src/barcodeFormat.js';

const fields='code,product_name,product_name_en,generic_name,brands,serving_size,serving_quantity,serving_quantity_unit,nutrition';
const cache=new Map(), pending=new Map();
let recentRequests=[];
const readNumber=(v)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
const safeText=(v)=>typeof v==='string'?v.trim().slice(0,200):'';
function quantity(value) {
  if(typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value))value=Number(value);
  return typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=100000?value:undefined;
}
function macro(n,unit,max) {
  const value=readNumber(n?.value);
  // Inequality labels (e.g. <1 g) are not exact measurements.
  if(value===null||(n.modifier&&n.modifier!=='=')||typeof n.unit!=='string')return null;
  const u=n.unit.trim().toLowerCase();
  const multiplier=unit==='g'?({g:1,mg:0.001,kg:1000}[u]):unit==='kcal'?({kcal:1,kj:1/4.184}[u]):undefined;
  if(multiplier===undefined)return null;
  const scaled=value*multiplier;
  return scaled<=max?scaled:null;
}
function basis(set) {
  if(set?.preparation!=='as_sold')return null;
  const per=typeof set.per==='string'?set.per.toLowerCase().replace(/\s/g,''):'';
  if(per==='100g')return {basisUnit:'g',basisAmount:100};
  if(per==='100ml')return {basisUnit:'ml',basisAmount:100};
  if(per==='serving') {
    const unit=String(set.per_unit??'').trim().toLowerCase(), amount=quantity(set.per_quantity);
    return amount&&(unit==='g'||unit==='ml')?{basisUnit:unit,basisAmount:amount}:{basisUnit:'serving',basisAmount:1};
  }
  return null;
}
function parseSet(set) {
  const b=basis(set);
  if(!b)return null;
  const n=set.nutrients??{}, max=b.basisUnit==='serving'?100000:b.basisUnit==='ml'?b.basisAmount*10:b.basisAmount;
  const macros={
    calories:macro(n['energy-kcal'],'kcal',max*9)??macro(n['energy-kj'],'kcal',max*9)??macro(n.energy,'kcal',max*9),
    protein_g:macro(n.proteins,'g',max),
    carbs_g:macro(n.carbohydrates,'g',max)??macro(n['carbohydrates-total'],'g',max),
    fat_g:macro(n.fat,'g',max),
    fibre_g:macro(n.fiber,'g',max),
  };
  if(b.basisUnit==='g'&&['protein_g','carbs_g','fat_g'].reduce((sum,key)=>sum+(macros[key]??0),0)>b.basisAmount*1.05){
    macros.protein_g=macros.carbs_g=macros.fat_g=null;
  }
  return {...b, macros};
}
export function normaliseOffProduct(product, requestedBarcode) {
  const code=normaliseBarcode(requestedBarcode);
  if(!code||!product||typeof product!=='object')return null;
  const returned=normaliseBarcode(product.code);
  if(!returned||returned.padStart(14,'0')!==code.padStart(14,'0')) return null;
  const name=safeText(product.product_name)||safeText(product.product_name_en)||safeText(product.generic_name);
  // Prioritize a complete as-sold set; never mix values from incompatible bases.
  const sets=[product.nutrition?.aggregated_set,...(Array.isArray(product.nutrition?.input_sets)?product.nutrition.input_sets:[])]
    .map(parseSet).filter(Boolean).sort((a,b)=>Object.values(b.macros).filter(v=>v!==null).length-Object.values(a.macros).filter(v=>v!==null).length);
  const best=sets[0]??{basisUnit:'serving',basisAmount:1,macros:{calories:null,protein_g:null,carbs_g:null,fat_g:null,fibre_g:null}};
  const label=safeText(product.serving_size);
  const servingUnit=String(product.serving_quantity_unit??'').trim().toLowerCase();
  const explicitMatch=label.match(/^\s*(\d+(?:\.\d+)?)\s*(g|ml)\b/i);
  const servingAmount=best.basisUnit==='serving'?1:servingUnit===best.basisUnit?quantity(product.serving_quantity):explicitMatch?.[2]?.toLowerCase()===best.basisUnit?quantity(Number(explicitMatch[1])):undefined;
  return {
    name,
    ...(safeText(product.brands)?{brand:safeText(product.brands)}:{}),
    barcode:code,
    ...best,
    ...(servingAmount?{servingAmount}:{}),
    ...(label?{servingLabel:label}:{}),
    source:'openfoodfacts',
    externalId:code,
    ...(name?{}:{missing:true}),
  };
}
export async function lookupBarcode(barcode,fetcher=fetch) {
  const code=normaliseBarcode(barcode);
  if(!code)throw Object.assign(new Error('Enter a valid EAN or UPC barcode.'),{status:400});
  const now=Date.now(), cached=cache.get(code);
  if(cached&&cached.expires>now)return cached.product;
  if(pending.has(code))return pending.get(code);
  recentRequests=recentRequests.filter(t=>now-t<60000);
  // Conservative per-instance throttling; upstream limits remain authoritative.
  if(recentRequests.length>=12)throw Object.assign(new Error('Too many product lookups. Please wait a minute.'),{status:429});
  recentRequests.push(now);
  const work=(async()=>{
    const url=new URL('https://world.openfoodfacts.org/api/v3/product/'+encodeURIComponent(code));
    url.searchParams.set('fields',fields);
    url.searchParams.set('lc','en');
    url.searchParams.set('cc','id');
    const response=await fetcher(url,{headers:{'User-Agent':'Fovyn/2.0 (https://fovyn-plum.vercel.app/)','Accept':'application/json'},signal:AbortSignal.timeout(10000),redirect:'error'});
    let product;
    if(response.status===404)product=null;
    else {
      if(!response.ok)throw Object.assign(new Error('Food catalogue temporarily unavailable.'),{status:response.status===429?429:502});
      const data=await response.json();
      if(!data.product)throw Object.assign(new Error('Food catalogue returned an unexpected response.'),{status:502});
      product=normaliseOffProduct(data.product,code);
      if(product===null)throw Object.assign(new Error('Food catalogue returned mismatched product data.'),{status:502});
    }
    // Store only selected public result data, with short retention and no user identity.
    if(cache.size>=100)cache.delete(cache.keys().next().value);
    cache.set(code,{product,expires:Date.now()+(product?600000:60000)});
    return product;
  })();
  pending.set(code,work);
  try{return await work;}finally{pending.delete(code);}
}

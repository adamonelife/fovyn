// Live lookup: only selected foods are persisted by the authenticated client.
import {normaliseOffProduct} from '../server/barcodeLookup.js';
const clean = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
export function normalizeUsda(food) {
  if (!food?.fdcId || typeof food.description !== 'string') return null;
  const nutrient = (id,unit) => clean(food.foodNutrients?.find(n=>n.nutrientId===id&&n.unitName?.toLowerCase()===unit)?.value);
  return {name:food.description,brand:food.brandOwner||food.brandName||undefined,source:'usda',externalId:String(food.fdcId),basisUnit:'g',basisAmount:100,
    ...(food.servingSizeUnit?.toLowerCase()==='g'&&clean(food.servingSize)>0?{servingAmount:food.servingSize,servingLabel:food.householdServingFullText||food.servingSize+' g'}:{}),
    macros:{calories:nutrient(1008,'kcal')??nutrient(2048,'kcal')??nutrient(2047,'kcal'),protein_g:nutrient(1003,'g'),carbs_g:nutrient(1005,'g'),fat_g:nutrient(1004,'g'),fibre_g:nutrient(1079,'g')}};
}
export function normalizeOff(food) {
  const normalized=normaliseOffProduct(food,String(food?.code??''));
  return normalized?.name?normalized:null;
}
const cache=new Map(),pending=new Map();
const oneMinute=60000;
let lastOff=0;
let usdaRequests=[];
async function getJson(url,headers={}) {
  const r=await fetch(url,{headers,signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw new Error('Provider unavailable');
  return r.json();
}
async function lookup(q){
  const warnings=[],foods=[];
  // Demo key is optional for low-volume initial use. Configure a free FDC key for normal usage.
  const key=process.env.USDA_FDC_API_KEY||'DEMO_KEY';
  const [usda,off]=await Promise.allSettled([
    (async()=>{
      const now=Date.now(),windowMs=oneMinute*60;
      usdaRequests=usdaRequests.filter(t=>now-t<windowMs*24);
      if((key==='DEMO_KEY'&&usdaRequests.length>=45)||usdaRequests.filter(t=>now-t<windowMs).length>=(key==='DEMO_KEY'?25:180)||usdaRequests.filter(t=>now-t<oneMinute).length>=8)throw new Error('USDA catalogue temporarily throttled.');
      usdaRequests.push(now);
      return getJson('https://api.nal.usda.gov/fdc/v1/foods/search?'+new URLSearchParams({api_key:key,query:q,pageSize:'20'}));
    })(),
    (async()=>{
      if(Date.now()-lastOff<6500)throw new Error('Packaged-food search temporarily throttled.');
      lastOff=Date.now();
      return getJson('https://world.openfoodfacts.org/cgi/search.pl?'+new URLSearchParams({search_terms:q,search_simple:'1',action:'process',json:'1',page_size:'15',fields:'code,product_name,product_name_en,generic_name,brands,nutrition,serving_size,serving_quantity,serving_quantity_unit'}),{'User-Agent':'Fovyn/2.0 (https://fovyn-plum.vercel.app)'});
    })()
  ]);
  if(usda.status==='fulfilled')foods.push(...(usda.value.foods||[]).map(normalizeUsda).filter(Boolean));else warnings.push('USDA catalogue temporarily unavailable.');
  if(off.status==='fulfilled')foods.push(...(off.value.products||[]).map(normalizeOff).filter(Boolean));else warnings.push('Packaged-food catalogue temporarily unavailable.');
  return {foods,warnings};
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(req.method!=='GET')return res.status(405).json({error:'GET required'});
  const token=req.headers.authorization;
  const url=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
  const key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(typeof token!=='string'||!token.startsWith('Bearer '))return res.status(401).json({error:'Sign in to search foods'});
  if(!url||!key)return res.status(503).json({error:'Authentication unavailable'});
  const q=typeof req.query.q==='string'?req.query.q.trim():'';
  if(q.length<2||q.length>100)return res.status(400).json({error:'Enter 2–100 characters'});
  try{
    const auth=await fetch(url+'/auth/v1/user',{headers:{apikey:key,Authorization:token},signal:AbortSignal.timeout(6000)});
    if(!auth.ok)return res.status(401).json({error:'Sign in again'});
    const k=q.toLowerCase();
    const existing=cache.get(k);
    if(existing&&Date.now()-existing.at<oneMinute*10)return res.status(200).json(existing.value);
    if(!pending.has(k))pending.set(k,lookup(q).finally(()=>pending.delete(k)));
    const value=await pending.get(k);
    if(value.foods.length){if(cache.size>=100)cache.delete(cache.keys().next().value);cache.set(k,{at:Date.now(),value});}
    return res.status(200).json(value);
  }catch{return res.status(502).json({error:'Catalogue temporarily unavailable'});}
}

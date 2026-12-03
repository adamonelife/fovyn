import assert from 'node:assert/strict';
import test from 'node:test';
import {normaliseBarcode,isValidGtin,expandUpce} from '../src/barcodeFormat.js';
import {normaliseOffProduct,lookupBarcode} from '../server/barcodeLookup.js';
import handler from '../api/nutrition-barcode.js';
const barcode='5901234123457';
const nutrient=(value,unit='g')=>({value,unit});
const product=(set={})=>({code:barcode,product_name:'Fixture product',brands:'Example',serving_size:'30 g',serving_quantity:30,serving_quantity_unit:'g',nutrition:{aggregated_set:{preparation:'as_sold',per:'100g',nutrients:{'energy-kcal':nutrient(240,'kcal'),proteins:nutrient(10),carbohydrates:nutrient(30),fat:nutrient(8),fiber:nutrient(2)},...set}}});
test('accepts checked EAN-13 and EAN-8, preserving zeros; converts UPC-A to EAN-13',()=>{
  assert.equal(normaliseBarcode(barcode),barcode);
  assert.equal(normaliseBarcode('96385074'),'96385074');
  assert.equal(normaliseBarcode('012345678905'),'0012345678905');
  assert.equal(normaliseBarcode('0 12345-67890 5'),'0012345678905');
  assert.ok(!isValidGtin('5901234123458'));
  assert.equal(normaliseBarcode('https://bad.example/'),null);
});
test('expands explicitly identified UPC-E and checks its GTIN',()=>{
  assert.equal(expandUpce('04252614'),'042100005264');
  assert.equal(normaliseBarcode('04252614','upc_e'),'0042100005264');
  assert.equal(normaliseBarcode('04252615','upc_e'),null);
});
test('normalises product macros with exact basis, serving and provenance',()=>{
  const food=normaliseOffProduct(product(),barcode);
  assert.equal(food.basisUnit,'g');
  assert.equal(food.basisAmount,100);
  assert.equal(food.servingAmount,30);
  assert.equal(food.source,'openfoodfacts');
  assert.equal(food.externalId,barcode);
  assert.deepEqual(food.macros,{calories:240,protein_g:10,carbs_g:30,fat_g:8,fibre_g:2});
});
test('uses explicit volume basis without converting grams to millilitres',()=>{
  const food=normaliseOffProduct(product({per:'100ml'}),barcode);
  assert.equal(food.basisUnit,'ml');
  assert.equal(food.servingAmount,undefined);
});
test('does not fabricate missing, ambiguous, negative, or impossible macros',()=>{
  const food=normaliseOffProduct(product({nutrients:{'energy-kj':nutrient(418.4,'kJ'),proteins:{...nutrient(1),modifier:'<'},carbohydrates:nutrient(-2),fat:nutrient(200),fiber:nutrient(0)}}),barcode);
  assert.ok(Math.abs(food.macros.calories-100)<1e-6);
  assert.equal(food.macros.protein_g,null);
  assert.equal(food.macros.carbs_g,null);
  assert.equal(food.macros.fat_g,null);
  assert.equal(food.macros.fibre_g,0);
});
test('rejects impossible combined mass and mismatching product code',()=>{
  const food=normaliseOffProduct(product({nutrients:{proteins:nutrient(70),carbohydrates:nutrient(50),fat:nutrient(10)}}),barcode);
  assert.equal(food.macros.protein_g,null);
  assert.equal(food.macros.carbs_g,null);
  assert.equal(food.macros.fat_g,null);
  assert.equal(normaliseOffProduct({...product(),code:'96385074'},barcode),null);
});
test('does not use prepared macros in place of as-sold values',()=>{
  const food=normaliseOffProduct(product({preparation:'prepared'}),barcode);
  assert.equal(food.macros.calories,null);
  assert.equal(food.basisUnit,'serving');
});
test('provider request uses product endpoint, declared user agent, and locale; deduplicates in-flight and cached results',async()=>{
  let calls=0;
  const mock=async(url,opts)=>{
    calls++;
    assert.equal(url.hostname,'world.openfoodfacts.org');
    assert.equal(url.pathname,'/api/v3/product/'+barcode);
    assert.equal(url.searchParams.get('cc'),'id');
    assert.match(opts.headers['User-Agent'],/Fovyn/);
    return Response.json({product:product()});
  };
  const [first,second]=await Promise.all([lookupBarcode(barcode,mock),lookupBarcode(barcode,mock)]);
  assert.equal(first.name,'Fixture product');
  assert.deepEqual(first,second);
  assert.deepEqual(first,await lookupBarcode(barcode,mock));
  assert.equal(calls,1);
});
test('missing product is distinct from upstream outages; failures are retryable',async()=>{
  let calls=0;
  const missing=()=>{calls++;return new Response('',{status:404});};
  assert.equal(await lookupBarcode('96385074',missing),null);
  assert.equal(await lookupBarcode('96385074',missing),null);
  assert.equal(calls,1);
  await assert.rejects(()=>lookupBarcode('0012345678905',()=>new Response('',{status:503})),/unavailable/i);
  await assert.rejects(()=>lookupBarcode('0012345678905',()=>new Response('',{status:429})),/unavailable/i);
  assert.equal(await lookupBarcode('0012345678905',()=>new Response('',{status:404})),null);
});
function reply(){
  return {code:0,body:null,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(body){this.body=body;return this}};
}
test('endpoint rejects unauthenticated requests and malformed or non-GET requests',async()=>{
  let res=reply();
  await handler({method:'POST',query:{barcode},headers:{}},res);
  assert.equal(res.code,405);
  res=reply();
  await handler({method:'GET',query:{barcode:'invalid'},headers:{}},res);
  assert.equal(res.code,400);
  res=reply();
  await handler({method:'GET',query:{barcode},headers:{}},res);
  assert.equal(res.code,401);
  assert.equal(res.headers['Cache-Control'],'no-store');
});

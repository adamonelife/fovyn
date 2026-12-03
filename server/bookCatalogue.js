// Open Library metadata only; never download or mirror their catalogue.
const base='https://openlibrary.org';
const cache=new Map();
let nextRequestAt=0;
const TTL=10*60*1000;
const clean=(v,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
const list=(v)=>Array.isArray(v)?v:[];
const year=(v)=>{const m=String(v??'').match(/\b\d{4}\b/);return m?Number(m[0]):null};
const key=(v,type)=>{const raw=clean(v,100).split('/').pop();return new RegExp('^OL[0-9]+'+type+'$').test(raw)?raw:''};
export function normalizeIsbn(v){const s=String(v??'').replace(/[\s-]/g,'').toUpperCase();if(/^\d{9}[\dX]$/.test(s)){if([...s].reduce((n,c,i)=>n+(c==='X'?10:Number(c))*(10-i),0)%11!==0)return '';const prefix='978'+s.slice(0,9);return prefix+((10-[...prefix].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0)%10)%10)}if(/^\d{13}$/.test(s)&&[...s].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0)%10===0)return s;return ''}
const isbns=(v)=>[...new Set(list(v).map(normalizeIsbn).filter(Boolean))].slice(0,8);
const cover=(v)=>Number.isSafeInteger(v)&&v>0?'https://covers.openlibrary.org/b/id/'+v+'-S.jpg?default=false':'';
export function normalizeSearch(raw){return list(raw?.docs).slice(0,20).flatMap(d=>{const workId=key(d.key,'W');const title=clean(d.title);if(!workId||!title)return [];const preferred=list(d.editions?.docs)[0];return [{workId,title,author:list(d.author_name).map(a=>clean(a,150)).filter(Boolean).slice(0,5).join(', '),year:year(d.first_publish_year),coverUrl:cover(d.cover_i),editionId:key(preferred?.key,'M'),description:''}]})}
export function normalizeEditions(raw){return list(raw?.entries).slice(0,30).flatMap(d=>{const editionId=key(d.key,'M');const title=clean(d.title);if(!editionId||!title)return [];return [{editionId,title,publisher:list(d.publishers).map(p=>clean(p,150)).filter(Boolean).slice(0,2).join(', '),year:year(d.publish_date),edition:clean(d.edition_name,150),isbns:isbns([...list(d.isbn_13),...list(d.isbn_10)]),coverUrl:cover(list(d.covers)[0]),series:list(d.series).map(s=>clean(s,150)).filter(Boolean).slice(0,5),description:clean(typeof d.description==='string'?d.description:d.description?.value,350)}]})}
const normalizedQuery=q=>{const isbn=normalizeIsbn(q);return isbn?'isbn:'+isbn:q.trim().replace(/[\x00-\x1f]/g,' ').slice(0,160)};
export class InvalidBookQuery extends Error{}
export async function lookupBooks({q,workId,editionId},fetcher=fetch){
 let url,transform;
 if(typeof q==='string'&&q.trim().length>=2&&q.length<=160&&!workId&&!editionId){
  const query=normalizedQuery(q);
  const params=new URLSearchParams({q:query,limit:'15',lang:'en',fields:'key,title,author_name,first_publish_year,cover_i,editions,editions.key'});
  url=base+'/search.json?'+params;transform=normalizeSearch;
 }else if(typeof workId==='string'&&/^OL[0-9]+W$/.test(workId)&&typeof editionId==='undefined'&&!q){
  url=base+'/works/'+workId+'/editions.json?limit=30';transform=normalizeEditions;
 }else if(typeof editionId==='string'&&/^OL[0-9]+M$/.test(editionId)&&!q&&!workId){
  url=base+'/books/'+editionId+'.json';transform=raw=>normalizeEditions({entries:[raw]});
 }else throw new InvalidBookQuery('Enter a book title, author or ISBN, or choose an edition.');
 const existing=cache.get(url);
 if(existing&&Date.now()-existing.time<TTL)return existing.promise;
 // One request per second per instance; cache and coalesce repeated lookups.
 const start=Math.max(Date.now(),nextRequestAt);nextRequestAt=start+1100;
 if(start-Date.now()>5000)throw new Error('Catalogue busy. Please wait a moment.');
 const promise=(async()=>{if(start>Date.now())await new Promise(r=>setTimeout(r,start-Date.now()));const contact=process.env.BOOK_CATALOGUE_CONTACT;const r=await fetcher(url,{headers:{accept:'application/json','User-Agent':contact?'Fovyn ('+contact+')':'Fovyn personal book discovery'},signal:AbortSignal.timeout(9000)});if(!r.ok)throw new Error('Catalogue returned an error.');return transform(await r.json())})();
 cache.set(url,{time:Date.now(),promise});if(cache.size>100)cache.delete(cache.keys().next().value);
 try{return await promise}catch(e){cache.delete(url);throw e}
}

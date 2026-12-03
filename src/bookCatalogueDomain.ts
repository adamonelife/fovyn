import type {Book,BookInput} from './weeklyRepository';
export type CatalogueWork={workId:string;title:string;author:string;year:number|null;coverUrl:string;editionId:string;description:string};
export type CatalogueEdition={editionId:string;title:string;publisher:string;year:number|null;edition:string;isbns:string[];coverUrl:string;series:string[];description:string};
const norm=(s:string)=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function canonIsbn(v:string){const s=v.replace(/[\s-]/g,'').toUpperCase();if(/^\d{9}[\dX]$/.test(s)){if([...s].reduce((n,c,i)=>n+(c==='X'?10:Number(c))*(10-i),0)%11!==0)return '';const p='978'+s.slice(0,9);return p+((10-[...p].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0)%10)%10)}return /^\d{13}$/.test(s)&&[...s].reduce((n,c,i)=>n+Number(c)*(i%2?3:1),0)%10===0?s:''}
const isbnSet=(s:string)=>new Set((s.match(/(?:ISBN(?:-1[03])?\s*[: ]\s*)?[\dXx][\dXx -]{8,20}[\dXx]/g)??[]).map(v=>canonIsbn(v.replace(/^ISBN(?:-1[03])?\s*[: ]\s*/i,''))).filter(Boolean));
export function findDuplicate(books:Book[], draft:Pick<BookInput,'title'|'author'|'edition'|'source_reference'>){
 const provenance=draft.source_reference??'';
 const work=provenance.match(/\bOL\d+W\b/)?.[0];
 const edition=provenance.match(/\bOL\d+M\b/)?.[0];
 const ids=isbnSet(provenance+' | '+draft.edition);
 return books.find(b=>{
  const old=b.source_reference??'';
  if((work&&old.includes(work))||(edition&&old.includes(edition)))return true;
  const oldIds=isbnSet(old+' | '+b.edition);
  if([...ids].some(i=>oldIds.has(i)))return true;
  return !!norm(draft.author)&&norm(b.title)===norm(draft.title)&&norm(b.author)===norm(draft.author);
 })
}
export function toBookDraft(work:CatalogueWork,edition:CatalogueEdition|undefined,status:BookInput['status'],ownership:BookInput['ownership'],seriesName:string,seriesOrder:number|null):BookInput{
 const isbn=edition?.isbns?.[0];
 const label=[edition?.edition,edition?.publisher,edition?.year,edition?.editionId&&'ISBN '+(isbn??'unknown')].filter(Boolean).join(' · ');
 return {title:edition?.title||work.title,author:work.author,edition:label,genre:'unspecified',format:'book',status,ownership,series_name:seriesName.trim(),series_order:seriesName.trim()?seriesOrder:null,source_reference:['Open Library',work.workId,edition?.editionId,edition?.isbns?.map(i=>'ISBN '+i).join(' · '),work.year&&'First published '+work.year].filter(Boolean).join(' | ')};
}
export function existingSeriesName(names:string[],providerSeries:string[]){if(providerSeries.length!==1)return '';const name=providerSeries[0];return names.find(n=>norm(n)===norm(name))??name}

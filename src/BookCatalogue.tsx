import {DialogLayer} from './ui';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './supabase';
import {loadBooks,saveBook,type Book,type BookInput} from './weeklyRepository';
import {findDuplicate,toBookDraft,existingSeriesName,type CatalogueEdition,type CatalogueWork} from './bookCatalogueDomain';
import './book-catalogue.css';
type Props={ownerId:string;isTest:boolean;books:Book[];onClose:()=>void;onManual:()=>void;onSaved:()=>Promise<void>};
async function lookup<T>(body:Record<string,string>,signal?:AbortSignal):Promise<T[]>{
 const {data}=await supabase.auth.getSession();if(!data.session)throw new Error('Sign in again');
 const r=await fetch('/api/book-search',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body),signal});
 const result=await r.json();if(!r.ok||!Array.isArray(result.results))throw new Error(result.error||'Book search unavailable');return result.results;
}
function Cover({url}:{url:string}){const [bad,setBad]=useState(false);return url&&!bad?<img className="catalogue-cover" src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setBad(true)}/>:<span className="catalogue-cover catalogue-cover-placeholder" aria-hidden="true">📖</span>}
export default function BookCatalogue({ownerId,isTest,books,onClose,onManual,onSaved}:Props){
 const [query,setQuery]=useState(''),[results,setResults]=useState<CatalogueWork[]>([]),[searched,setSearched]=useState(false),[work,setWork]=useState<CatalogueWork>(),[editions,setEditions]=useState<CatalogueEdition[]>([]),[edition,setEdition]=useState<CatalogueEdition>(),[loadedEditions,setLoadedEditions]=useState(false),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState<BookInput['status']>('want'),[ownership,setOwnership]=useState<BookInput['ownership']>('unknown'),[series,setSeries]=useState(''),[volume,setVolume]=useState('');
 const controller=useRef<AbortController|null>(null),lock=useRef(false);
 useEffect(()=>()=>controller.current?.abort(),[]);
 const names=[...new Set(books.map(b=>b.series_name).filter((s):s is string=>Boolean(s)))].sort();
 const request=async<T,>(body:Record<string,string>,apply:(rows:T[])=>void)=>{
  controller.current?.abort();const c=new AbortController();controller.current=c;setError('');setBusy(true);
  try{const rows=await lookup<T>(body,c.signal);if(!c.signal.aborted)apply(rows)}catch(e){if(!c.signal.aborted)setError((e as Error).message||'Search unavailable. Add manually.')}finally{if(!c.signal.aborted)setBusy(false)}
 };
 const search=(input=query)=>{const q=input.trim();if(q.length<2)return;setQuery(q);setWork(undefined);setResults([]);setSearched(true);void request<CatalogueWork>({q},setResults)};
 const selectEdition=(e:CatalogueEdition|undefined)=>{setEdition(e);setSeries(existingSeriesName(names,e?.series??[]));setVolume('')};
 const chooseWork=(w:CatalogueWork)=>{setWork(w);setEditions([]);setLoadedEditions(false);selectEdition(undefined);if(w.editionId){void request<CatalogueEdition>({editionId:w.editionId},rows=>{setEditions(rows);if(rows[0])selectEdition(rows[0])})}else{void loadEditions(w)}};
 const loadEditions=async(w:CatalogueWork)=>request<CatalogueEdition>({workId:w.workId},rows=>{setLoadedEditions(true);setEditions(prev=>[...prev,...rows.filter(e=>!prev.some(p=>p.editionId===e.editionId))])});
 const draft=work?toBookDraft(work,edition,status,ownership,series,volume?Number(volume):null):undefined;
 const duplicate=draft&&findDuplicate(books,draft);
 const add=async()=>{if(!draft||lock.current||duplicate)return;lock.current=true;setSaving(true);setError('');try{
  if(!draft.author.trim())throw new Error('Author is missing. Use manual addition to enter the author.');
  if(volume&&(!Number.isFinite(Number(volume))||Number(volume)<=0))throw new Error('Enter a positive volume number.');
  if(findDuplicate(await loadBooks(ownerId),draft))throw new Error('This book is already in your library. No duplicate was added.');
  await saveBook(ownerId,isTest,draft);await onSaved();
 }catch(e){setError((e as Error).message||'Could not save book')}finally{lock.current=false;setSaving(false)}};
 return <DialogLayer title={work?"Choose edition":"Find a book"} close={onClose} busy={saving}><section className="goal-sheet weekly-form book-catalogue">
 <button className="sheet-close" type="button" aria-label="Close book search" onClick={onClose} disabled={saving}>×</button>
 <h2>{work?'Choose edition':'Find a book'}</h2>
 {!work?<><form className="book-catalogue-search" onSubmit={e=>{e.preventDefault();search()}}><label>Title, author or ISBN<input type="search" data-dialog-initial-focus value={query} maxLength={160} onChange={e=>setQuery(e.target.value)} placeholder="e.g. The Goal, Goldratt or ISBN"/></label><button className="save-record" disabled={busy||query.trim().length<2}>Search</button></form>
 {busy&&<p role="status">Searching Open Library…</p>}{searched&&!busy&&!results.length&&!error&&<p>No matches. Try another search or add manually.</p>}
 <div className="book-catalogue-results">{results.map(w=><button type="button" className="catalogue-result" key={w.workId} onClick={()=>chooseWork(w)}><Cover url={w.coverUrl}/><span><b>{w.title}</b><small>{w.author||'Author unknown'}{w.year?' · '+w.year:''}</small>{findDuplicate(books,toBookDraft(w,undefined,'want','unknown','',null))&&<small>Already in your library</small>}</span><span aria-hidden="true">›</span></button>)}</div>
 </>:<>
 <button className="soft-button" type="button" onClick={()=>{controller.current?.abort();setBusy(false);setError('');setWork(undefined)}} disabled={saving}>← Results</button>
 <div className="catalogue-selected"><Cover key={edition?.editionId??work.workId} url={edition?.coverUrl||work.coverUrl}/><div><strong>{edition?.title||work.title}</strong><p>{work.author||'Author unknown'}{work.year?' · First published '+work.year:''}</p><a href={'https://openlibrary.org/works/'+work.workId} target="_blank" rel="noreferrer">Open Library ↗</a></div></div>
 {busy&&<p role="status">Loading editions…</p>}
 <label>Edition<select value={edition?.editionId??''} onChange={e=>selectEdition(editions.find(x=>x.editionId===e.target.value))}><option value="">Work only (edition unknown)</option>{editions.map(e=><option key={e.editionId} value={e.editionId}>{[e.title,e.edition,e.publisher,e.year,e.isbns[0]].filter(Boolean).join(' · ')}</option>)}</select></label>
 {!loadedEditions&&<button className="soft-button" type="button" disabled={busy||saving} onClick={()=>void loadEditions(work)}>Show more editions</button>}
 {edition?.isbns.length? <p className="book-meta">ISBN: {edition.isbns.join(' · ')}</p>:null}
 {edition?.description&&<p className="book-meta">{edition.description}</p>}
 <label>Reading status<select value={status} onChange={e=>setStatus(e.target.value as BookInput['status'])}><option value="want">Want to read</option><option value="reading">Currently reading</option><option value="completed">Completed</option><option value="paused">Paused</option><option value="unspecified">Unknown</option></select></label>
 <label>Ownership<select value={ownership} onChange={e=>setOwnership(e.target.value as BookInput['ownership'])}><option value="unknown">Unknown</option><option value="owned">Owned</option><option value="not_owned">Not owned</option></select></label>
 <label>Series (optional)<input list="catalogue-series-options" value={series} onChange={e=>setSeries(e.target.value)} placeholder="Select existing or enter series"/><datalist id="catalogue-series-options">{[...new Set([...names,...(edition?.series??[])])].map(n=><option key={n} value={n}/>)}</datalist></label>
 {series&&<><label>Volume number (optional)<input type="number" min="0.1" step="0.1" value={volume} onChange={e=>setVolume(e.target.value)} placeholder="Unknown"/></label>{books.filter(b=>b.series_name===series).length>0&&<details><summary>Other books in this series in your library</summary>{books.filter(b=>b.series_name===series).map(b=><p key={b.id}>{b.series_order??'—'} · {b.title}</p>)}</details>}<button className="soft-button" type="button" disabled={busy||saving} onClick={()=>search(series)}>Search catalogue for this series</button></>}
 {duplicate?<p role="status" className="book-duplicate">Already in library: {duplicate.title} · {duplicate.author}. Different editions of the same work are not automatically duplicated.</p>:<button className="save-record" disabled={busy||saving} type="button" onClick={()=>void add()}>{saving?'Adding…':'Add to Library'}</button>}
 </>}
 {error&&<p role="alert" className="weekly-error">{error}</p>}
 <button type="button" className="soft-button" onClick={onManual} disabled={saving}>Add manually</button>
 <small>Book data provided by <a href="https://openlibrary.org" target="_blank" rel="noreferrer">Open Library</a>. Search is on demand; existing library entries remain available offline from the provider.</small>
 </section></DialogLayer>
}

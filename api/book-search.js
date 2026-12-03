import {lookupBooks,InvalidBookQuery} from '../server/bookCatalogue.js';
const last=new Map();
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='POST')return res.status(405).json({error:'POST required'});
 const token=req.headers.authorization;
 if(typeof token!=='string'||!token.startsWith('Bearer '))return res.status(401).json({error:'Sign in to find books'});
 const url=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
 const key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
 if(!url||!key)return res.status(503).json({error:'Authentication unavailable'});
 try{
  const auth=await fetch(url+'/auth/v1/user',{headers:{apikey:key,Authorization:token},signal:AbortSignal.timeout(8000)});
  if(!auth.ok)return res.status(401).json({error:'Sign in again'});
  const user=await auth.json();if(typeof user.id!=='string')return res.status(401).json({error:'Sign in again'});
  const now=Date.now();const recent=(last.get(user.id)||[]).filter(t=>now-t<10000);if(recent.length>=6)return res.status(429).json({error:'Please wait a moment before searching again.'});
  last.set(user.id,[...recent,now]);if(last.size>500)last.delete(last.keys().next().value);
  let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body}catch{return res.status(400).json({error:'Invalid search'})}
  if(!body||typeof body!=='object'||Array.isArray(body))return res.status(400).json({error:'Invalid search'});
  const results=await lookupBooks(body);
  return res.status(200).json({results,provider:'Open Library'});
 }catch(e){return res.status(e instanceof InvalidBookQuery?400:503).json({error:e instanceof InvalidBookQuery?e.message:'Book catalogue temporarily unavailable. You can still add a book manually.'})}
}

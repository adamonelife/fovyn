import {lookupBarcode} from '../server/barcodeLookup.js';
import {normaliseBarcode} from '../src/barcodeFormat.js';
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'GET required'});
  const code=normaliseBarcode(req.query?.barcode);
  if(!code)return res.status(400).json({error:'Enter a valid EAN or UPC barcode.'});
  const token=req.headers.authorization;
  if(typeof token!=='string'||!token.startsWith('Bearer '))return res.status(401).json({error:'Sign in to look up products.'});
  const url=process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL;
  const key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url||!key)return res.status(503).json({error:'Authentication service unavailable.'});
  try{
    const auth=await fetch(url+'/auth/v1/user',{headers:{apikey:key,Authorization:token},signal:AbortSignal.timeout(5000)});
    if(!auth.ok)return res.status(auth.status===401||auth.status===403?401:503).json({error:auth.status===401||auth.status===403?'Sign in again.':'Authentication service unavailable.'});
  }catch{return res.status(503).json({error:'Authentication service unavailable.'});}
  try{
    const product=await lookupBarcode(code);
    return res.status(200).json({product});
  }catch(error){
    return res.status(error?.status===429?429:502).json({error:error?.status===429?'Too many lookups. Please wait a minute.':'Could not reach the food catalogue. Try again or enter the nutrition label yourself.'});
  }
}

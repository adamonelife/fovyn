import {calendarAction,calendarConfig,calendarError} from '../server/calendarGoogle.js';

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Referrer-Policy','no-referrer');
 if(req.method!=='POST')return res.status(405).json({error:'POST required'});
 let body;try{body=typeof req.body==='string'?JSON.parse(req.body):req.body;}catch{return res.status(400).json({error:'Invalid calendar request.'})}
 if(!body||typeof body!=='object'||Array.isArray(body))return res.status(400).json({error:'Invalid calendar request.'});
 const config=calendarConfig(process.env,req.headers.host);
 // No cross-origin API access: the existing Fovyn client sends a Bearer
 // token, never Google credentials, and receives only explicit metadata.
 try{return res.status(200).json(await calendarAction(config,{token:req.headers.authorization,context:req.headers['x-fovyn-data-context'],body}));}
 catch(error){const safe=calendarError(error);return res.status(safe.status).json({error:safe.error,...(safe.code?{status:safe.code}:{})});}
}

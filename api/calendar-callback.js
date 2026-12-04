import {calendarConfig,completeCalendarAuthorization} from '../server/calendarGoogle.js';

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
 if(req.method!=='GET')return res.status(405).send('GET required');
 let connected=false;
 try{connected=await completeCalendarAuthorization(calendarConfig(process.env,req.headers.host),req.query??{});}catch{/* Never render or log Google/provider/token errors. */}
 // No user-provided redirect targets, no token/code/state in HTML, no external
 // resources. Android's existing external browser can complete the connection;
 // the verified owner refreshes Planning in Fovyn after returning.
 return res.status(connected?200:400).send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fovyn Calendar</title><main><h1>${connected?'Google Calendar connected':'Calendar connection not completed'}</h1><p>${connected?'Return to Fovyn Planning and refresh to select calendars.':'Return to Fovyn Planning and try again if you wish.'}</p><p>No Google Calendar events have been changed.</p><a href="/">Open Fovyn in this browser</a></main></html>`);
}

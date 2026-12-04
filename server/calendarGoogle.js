import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';

const scope='https://www.googleapis.com/auth/calendar.readonly';
const hosts={alpha:'fovyn-plum.vercel.app',development:'forbair-git-develop-adamonelife-9151s-projects.vercel.app'};
const googleApi='https://www.googleapis.com/calendar/v3';
const tokenEndpoint='https://oauth2.googleapis.com/token';
const revokeEndpoint='https://oauth2.googleapis.com/revoke';
const table='calendar_google_connections';
const maxCalendars=8,maxPages=4,maxEvents=250;
const timeout=6000;
const sha=x=>createHash('sha256').update(x).digest('hex');
const urlParams=fields=>new URLSearchParams(Object.entries(fields).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>[k,String(v)]));
const random=()=>randomBytes(32).toString('base64url');
class CalendarError extends Error{constructor(status,message,code){super(message);this.status=status;this.code=code;}}
const unavailable=()=>new CalendarError(503,'Calendar temporarily unavailable. Availability is unknown.');
const disconnected=()=>new CalendarError(409,'Calendar connection changed. Refresh and try again.');

/** An explicit server-only enablement gate, even when credentials exist. */
export function calendarConfig(env=process.env,host){
 if(env.FOVYN_GOOGLE_ENABLED!=='true')return null;
 const environment=env.FOVYN_ENVIRONMENT,expected=hosts[environment];
 if(!expected||host!==expected||env.FOVYN_GOOGLE_REDIRECT_URI!==`https://${expected}/api/calendar-callback`)return null;
 const url=env.SUPABASE_URL||env.VITE_SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL,key=env.VITE_SUPABASE_PUBLISHABLE_KEY||env.NEXT_PUBLIC_SUPABASE_ANON_KEY,secret=env.SUPABASE_SECRET_KEY||env.SUPABASE_SERVICE_ROLE_KEY;
 const clientId=env.FOVYN_GOOGLE_CLIENT_ID,clientSecret=env.FOVYN_GOOGLE_CLIENT_SECRET,tokenKey=env.FOVYN_GOOGLE_TOKEN_KEY;
 if(!url||!key||!secret||!clientId||!clientSecret||!tokenKey)return null;
 let encryptionKey;try{if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url))return null;encryptionKey=Buffer.from(tokenKey,'base64');if(encryptionKey.length!==32)return null;}catch{return null}
 return {environment,url:url.replace(/\/$/,''),key,secret,clientId,clientSecret,encryptionKey,redirect:env.FOVYN_GOOGLE_REDIRECT_URI};
}
const aad=(config,owner,purpose)=>Buffer.from(`fovyn-calendar-v1:${config.environment}:${owner}:${purpose}`);
export function sealCalendarSecret(config,owner,purpose,plain){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',config.encryptionKey,iv);cipher.setAAD(aad(config,owner,purpose));
 const body=Buffer.concat([cipher.update(plain,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64url');
}
export function openCalendarSecret(config,owner,purpose,sealed){
 const value=Buffer.from(sealed,'base64url');if(value.length<29)throw unavailable();
 try{const decipher=createDecipheriv('aes-256-gcm',config.encryptionKey,value.subarray(0,12));decipher.setAAD(aad(config,owner,purpose));decipher.setAuthTag(value.subarray(12,28));return Buffer.concat([decipher.update(value.subarray(28)),decipher.final()]).toString('utf8');}catch{throw unavailable()}
}
const isOwner=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
async function fetchSafe(fetcher,url,opts={}){try{return await fetcher(url,{...opts,signal:AbortSignal.timeout(timeout),redirect:'error'})}catch{throw unavailable()}}
async function jsonSafe(response){try{return await response.json()}catch{throw unavailable()}}
async function verifiedOwner(config,token,fetcher){
 if(typeof token!=='string'||!/^Bearer [^\s]+$/.test(token)||token.length>8192)throw new CalendarError(401,'Sign in to connect Google Calendar.');
 const response=await fetchSafe(fetcher,`${config.url}/auth/v1/user`,{headers:{apikey:config.key,Authorization:token}});
 if(response.status===401||response.status===403)throw new CalendarError(401,'Sign in again.');if(!response.ok)throw unavailable();
 const {id}=await jsonSafe(response);if(!isOwner(id))throw new CalendarError(401,'Sign in again.');return id;
}
const dbHeaders=config=>({apikey:config.secret,...(config.secret.startsWith('eyJ')?{Authorization:`Bearer ${config.secret}`}:{}) ,'Content-Type':'application/json',Prefer:'return=representation'});
/** Service role is never exposed to a client; all normal queries bind verified
 * owner + deployment environment. Callback lookup uses a high-entropy state's
 * hash and then binds the matching owner, generation and environment. */
function repository(config,fetcher){
 const rowFields='owner_id,environment,generation,status,flow_state_hash,flow_expires_at,verifier_ciphertext,refresh_ciphertext,selected_calendar_ids,updated_at';
 async function request(method,params,body,prefer){
  const result=await fetchSafe(fetcher,`${config.url}/rest/v1/${table}?${urlParams(params)}`,{method,headers:{...dbHeaders(config),...(prefer?{Prefer:prefer}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(!result.ok)throw unavailable();const rows=await jsonSafe(result);if(!Array.isArray(rows)||rows.length>1)throw unavailable();return rows[0]??null;
 }
 const filters=owner=>({owner_id:`eq.${owner}`,environment:`eq.${config.environment}`});
 const assert=(row,owner)=>{if(row&&(row.owner_id!==owner||row.environment!==config.environment))throw unavailable();return row};
 return {
  get:async owner=>assert(await request('GET',{...filters(owner),select:rowFields,limit:1}),owner),
  byState:async state=>{const row=await request('GET',{flow_state_hash:`eq.${sha(state)}`,environment:`eq.${config.environment}`,status:'eq.pending',select:rowFields,limit:1});if(row&&(!isOwner(row.owner_id)||row.flow_state_hash!==sha(state)||row.environment!==config.environment))throw unavailable();return row},
  insert:async (owner,value)=>assert(await request('POST',{on_conflict:'owner_id,environment',select:rowFields},{...value,owner_id:owner,environment:config.environment},'resolution=ignore-duplicates,return=representation'),owner),
  patch:async(owner,row,value,extra={})=>assert(await request('PATCH',{...filters(owner),generation:`eq.${row.generation}`,status:`eq.${row.status}`,...extra,select:rowFields},{...value,updated_at:new Date().toISOString()}),owner),
  remove:async(owner,row)=>assert(await request('DELETE',{...filters(owner),generation:`eq.${row.generation}`,status:`eq.${row.status}`,select:rowFields}),owner),
 };
}
const clearFlow={flow_state_hash:null,flow_expires_at:null,verifier_ciphertext:null};
const stateFresh=row=>Date.parse(row.flow_expires_at)>Date.now();
const granted=token=>typeof token.scope==='string'&&token.scope.trim().split(/\s+/).every(s=>s===scope);
async function exchangeToken(config,fields,fetcher){
 const response=await fetchSafe(fetcher,tokenEndpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:urlParams({client_id:config.clientId,client_secret:config.clientSecret,...fields})});
 const payload=await jsonSafe(response);if(!response.ok){if(payload.error==='invalid_grant')return {revoked:true};throw unavailable()}
 if(typeof payload.access_token!=='string'||payload.access_token.length>8192)throw unavailable();return payload;
}
async function revokeToken(token,fetcher){try{const r=await fetchSafe(fetcher,revokeEndpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:urlParams({token})});return r.ok||r.status===400}catch{return false}}
async function begin(config,owner,repo){
 const existing=await repo.get(owner);if(existing?.status==='connected')throw new CalendarError(409,'Disconnect your existing calendar first.');if(existing?.status==='disconnecting')throw new CalendarError(409,'Finish disconnecting before connecting again.');if(existing?.status==='exchanging'&&stateFresh(existing))throw new CalendarError(409,'Calendar authorisation is still being completed. Refresh shortly.');
 // A new explicitly requested flow supersedes older pending/exchanging flow;
 // the conditional generation gate prevents an obsolete callback from saving.
 const verifier=random(),state=random(),generation=randomUUID(),pending={generation,status:'pending',flow_state_hash:sha(state),flow_expires_at:new Date(Date.now()+600000).toISOString(),verifier_ciphertext:sealCalendarSecret(config,owner,'verifier',verifier),refresh_ciphertext:null,selected_calendar_ids:[]};
 const row=existing?await repo.patch(owner,existing,pending):await repo.insert(owner,pending);if(!row)throw disconnected();
 const challenge=createHash('sha256').update(verifier).digest('base64url');
 const authorizationUrl=`https://accounts.google.com/o/oauth2/v2/auth?${urlParams({client_id:config.clientId,redirect_uri:config.redirect,response_type:'code',scope,access_type:'offline',prompt:'consent select_account',include_granted_scopes:'false',state,code_challenge:challenge,code_challenge_method:'S256'})}`;
 return {status:'disconnected',authorizationUrl};
}
/** Unauthenticated callback uses an expiring single-use state from the
 * verified owner's initiated request; it never accepts owner from a URL. */
export async function completeCalendarAuthorization(config,{state,code,error},fetcher=fetch){
 if(!config||typeof state!=='string'||!/^[\w-]{43}$/.test(state)||typeof code!=='string'||code.length>4096||error)return false;
 const repo=repository(config,fetcher),row=await repo.byState(state);if(!row||!stateFresh(row))return false;
 const claimed=await repo.patch(row.owner_id,row,{status:'exchanging'},{flow_state_hash:`eq.${sha(state)}`,flow_expires_at:`gt.${new Date().toISOString()}`});if(!claimed)return false;
 const owner=row.owner_id,verifier=openCalendarSecret(config,owner,'verifier',row.verifier_ciphertext);
 let token;try{token=await exchangeToken(config,{grant_type:'authorization_code',code,redirect_uri:config.redirect,code_verifier:verifier},fetcher)}catch{return false}
 if(token.revoked||!granted(token)||typeof token.refresh_token!=='string'||token.refresh_token.length>8192){await repo.patch(owner,claimed,{status:'revoked',...clearFlow,refresh_ciphertext:null,selected_calendar_ids:[]});return false;}
 const saved=await repo.patch(owner,claimed,{status:'connected',...clearFlow,refresh_ciphertext:sealCalendarSecret(config,owner,'refresh',token.refresh_token),selected_calendar_ids:[]});return !!saved;
}
async function activeToken(config,owner,repo,row,fetcher){
 const token=openCalendarSecret(config,owner,'refresh',row.refresh_ciphertext),payload=await exchangeToken(config,{grant_type:'refresh_token',refresh_token:token},fetcher);
 if(payload.revoked){
  // A racing rotation/reconnect wins; do not invalidate newer credentials.
  const changed=await repo.patch(owner,row,{status:'revoked',refresh_ciphertext:null,selected_calendar_ids:[],...clearFlow},{refresh_ciphertext:`eq.${row.refresh_ciphertext}`});
  if(!changed)throw disconnected();throw new CalendarError(409,'Google access expired or was revoked. Reconnect your calendar.','revoked');
 }
 if(payload.scope&&!granted(payload))throw unavailable();
 let current=row;
 if(typeof payload.refresh_token==='string'&&payload.refresh_token!==token){
  const next=await repo.patch(owner,row,{refresh_ciphertext:sealCalendarSecret(config,owner,'refresh',payload.refresh_token)},{refresh_ciphertext:`eq.${row.refresh_ciphertext}`});if(!next)throw disconnected();current=next;
 }
 return {token:payload.access_token,row:current};
}
async function disconnect(config,owner,repo,existing,fetcher){
 if(!existing)return {status:'disconnected'};
 if(existing.status==='disconnecting'&&Date.now()-Date.parse(existing.updated_at)<30000)throw new CalendarError(409,'Disconnect is already in progress. Refresh shortly.');
 const row=await repo.patch(owner,existing,{status:'disconnecting',generation:randomUUID(),...clearFlow,selected_calendar_ids:[]},{updated_at:`eq.${existing.updated_at}`,...(existing.refresh_ciphertext?{refresh_ciphertext:`eq.${existing.refresh_ciphertext}`}:{})});if(!row)throw disconnected();
 // New flows are refused until the revoke/delete operation has completed.
 let revoked=true;if(row.refresh_ciphertext){try{revoked=await revokeToken(openCalendarSecret(config,owner,'refresh',row.refresh_ciphertext),fetcher)}catch{revoked=false}}
 const removed=await repo.remove(owner,row);if(!removed)throw disconnected();
 return {status:'disconnected',...(revoked?{}:{error:'Disconnected from Fovyn. Google revocation could not be confirmed; remove Fovyn access in your Google Account settings.'})};
}
async function providerRead(path,token,fetcher,options={}){
 const r=await fetchSafe(fetcher,`${googleApi}${path}`,{...options,headers:{Authorization:`Bearer ${token}`,...options.headers}});
 if(!r.ok)throw unavailable();return jsonSafe(r);
}
async function pages(path,params,token,fetcher,limit=maxPages){
 const values=[];let next;
 for(let i=0;i<limit;i++){
  const data=await providerRead(`${path}?${urlParams({...params,pageToken:next})}`,token,fetcher);
  if(!Array.isArray(data.items??[]))throw unavailable();values.push(...(data.items??[]));next=data.nextPageToken;if(!next)return {items:values,complete:true};
 }
 return {items:values,complete:false};
}
const validZone=zone=>{try{return typeof zone==='string'&&zone.length<80&&!!new Intl.DateTimeFormat('en',{timeZone:zone})}catch{return false}};
const validDate=day=>typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(`${day}T00:00:00Z`))&&new Date(`${day}T00:00:00Z`).toISOString().slice(0,10)===day;
function dateAtZone(day,zone){if(!validDate(day)||!validZone(zone))return null;const utc=Date.parse(`${day}T00:00:00Z`);const offset=ms=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));const p=type=>Number(parts.find(x=>x.type===type)?.value);return Date.UTC(p('year'),p('month')-1,p('day'),p('hour'),p('minute'),p('second'))-ms};const first=utc-offset(utc);return new Date(utc-offset(first)).toISOString();}
async function calendarList(token,fetcher){
 const result=await pages('/users/me/calendarList',{showDeleted:'false',showHidden:'false',maxResults:250,fields:'nextPageToken,items(id,summary,summaryOverride,timeZone,accessRole,primary,selected,hidden,deleted)'},token,fetcher);
 return {...result,items:result.items.filter(x=>typeof x.id==='string'&&x.id.length<=1024&&!x.hidden&&!x.deleted&&['owner','writer','reader','freeBusyReader'].includes(x.accessRole)).map(x=>({id:x.id,title:String(x.summaryOverride||x.summary||'Calendar').slice(0,160),primary:x.primary===true,timezone:validZone(x.timeZone)?x.timeZone:null,accessRole:x.accessRole}))};
}
const isoInstant=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x))?new Date(x).toISOString():null;
export function normalizeCalendarEvent(calendar,event){
 if(event.status==='cancelled')return null;
 const allDay=!!event.start?.date;
 const startAt=allDay?dateAtZone(event.start.date,event.start.timeZone||calendar.timezone):isoInstant(event.start?.dateTime),endAt=allDay?dateAtZone(event.end?.date,event.end?.timeZone||calendar.timezone):isoInstant(event.end?.dateTime);
 if(!startAt||!endAt||Date.parse(endAt)<=Date.parse(startAt)||typeof event.id!=='string')throw unavailable();
 const privateEvent=['private','confidential'].includes(event.visibility);
 return {id:`${calendar.id}:${event.id}`,calendarId:calendar.id,title:privateEvent?'Private commitment':String(event.summary||'Commitment').slice(0,180),startAt,endAt,allDay,...(allDay?{startDate:event.start.date,endDateExclusive:event.end.date}:{}),busy:event.transparency!=='transparent'};
}
function range(body){const start=isoInstant(body.startAt),end=isoInstant(body.endAt),zone=body.timezone;if(!start||!end||!validZone(zone)||Date.parse(end)<=Date.parse(start)||Date.parse(end)-Date.parse(start)>32*86400000)throw new CalendarError(400,'Choose a valid calendar range (up to 31 days).');return {start,end,zone}}
async function calendarEvents(calendar,token,r,fetcher){
 if(calendar.accessRole==='freeBusyReader'){
  const data=await providerRead('/freeBusy',token,fetcher,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({timeMin:r.start,timeMax:r.end,timeZone:r.zone,items:[{id:calendar.id}]})});const c=data.calendars?.[calendar.id];if(!c||c.errors?.length||!Array.isArray(c.busy))return {events:[],complete:false};
  return {events:c.busy.map((x,i)=>normalizeCalendarEvent(calendar,{id:`busy-${i}-${x.start}`,start:{dateTime:x.start},end:{dateTime:x.end},summary:'Busy commitment'})),complete:true};
 }
 const response=await pages(`/calendars/${encodeURIComponent(calendar.id)}/events`,{singleEvents:'true',showDeleted:'false',timeMin:r.start,timeMax:r.end,timeZone:r.zone,orderBy:'startTime',maxResults:maxEvents,fields:'nextPageToken,items(id,summary,start,end,status,transparency,visibility)'},token,fetcher);
 return {events:response.items.map(e=>normalizeCalendarEvent(calendar,e)).filter(Boolean),complete:response.complete};
}
export async function calendarAction(config,{token,context,body},fetcher=fetch){
 if(context==='test')return {status:'test-disabled',complete:false};if(context!==undefined&&context!=='real')return {status:'unavailable',complete:false};if(!config)return {status:'unconfigured',complete:false};
 const owner=await verifiedOwner(config,token,fetcher),repo=repository(config,fetcher),action=body?.action;
 if(!['status','connect','events','select','disconnect'].includes(action))throw new CalendarError(400,'Unknown calendar action.');
 if(action==='connect')return begin(config,owner,repo);
 const existing=await repo.get(owner);if(action==='disconnect')return disconnect(config,owner,repo,existing,fetcher);
 if(!existing||existing.status==='pending'||existing.status==='exchanging')return {status:'disconnected',complete:false};
 if(existing.status==='revoked')return {status:'revoked',complete:false};if(existing.status!=='connected')return {status:'unavailable',complete:false,error:'Disconnect is still pending; tap Disconnect to retry.'};
 if(action==='status')return {status:'connected',selectedIds:existing.selected_calendar_ids??[],complete:false};
 const active=await activeToken(config,owner,repo,existing,fetcher),list=await calendarList(active.token,fetcher),calendars=list.items;
 let selected=active.row.selected_calendar_ids??[];
 if(action==='select'){
  if(!Array.isArray(body.ids)||body.ids.length>maxCalendars||new Set(body.ids).size!==body.ids.length||!body.ids.every(id=>typeof id==='string'&&calendars.some(c=>c.id===id)))throw new CalendarError(400,'Choose up to eight available calendars.');
  const saved=await repo.patch(owner,active.row,{selected_calendar_ids:body.ids},{refresh_ciphertext:`eq.${active.row.refresh_ciphertext}`});if(!saved)throw disconnected();selected=saved.selected_calendar_ids;
  return {status:'connected',calendars,selectedIds:selected,events:[],complete:false};
 }
 const r=range(body),known=calendars.filter(c=>selected.includes(c.id)),parts=await Promise.all(known.map(async c=>{try{return await calendarEvents(c,active.token,r,fetcher)}catch{return {events:[],complete:false}}}));
 // Re-read scope before exposing event data; a racing disconnect or selection
 // change makes this request stale and cannot restore deleted credentials.
 const latest=await repo.get(owner);if(!latest||latest.generation!==active.row.generation||latest.status!=='connected'||JSON.stringify(latest.selected_calendar_ids)!==JSON.stringify(selected))throw disconnected();
 const complete=selected.length>0&&list.complete&&known.length===selected.length&&parts.every(p=>p.complete);
 return {status:'connected',calendars,selectedIds:selected,events:parts.flatMap(p=>p.events).sort((a,b)=>a.startAt.localeCompare(b.startAt)),complete,refreshedAt:new Date().toISOString(),...(!complete&&selected.length?{error:'Some selected calendars could not be completely read. Availability is unknown.'}:{})};
}
export function calendarError(reason){return reason instanceof CalendarError?{status:reason.status,error:reason.message,code:reason.code}:{status:503,error:'Calendar temporarily unavailable. Availability is unknown.'};}

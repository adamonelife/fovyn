import {describe,it,expect} from 'vitest';
import {calendarAction,calendarConfig,completeCalendarAuthorization,openCalendarSecret,sealCalendarSecret,normalizeCalendarEvent,calendarError} from './calendarGoogle.js';

const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222',scope='https://www.googleapis.com/auth/calendar.readonly',host='fovyn-plum.vercel.app';
const env={FOVYN_GOOGLE_ENABLED:'true',FOVYN_ENVIRONMENT:'alpha',FOVYN_GOOGLE_REDIRECT_URI:`https://${host}/api/calendar-callback`,SUPABASE_URL:'https://synthetic.supabase.co',VITE_SUPABASE_PUBLISHABLE_KEY:'synthetic-public',SUPABASE_SECRET_KEY:'synthetic-secret',FOVYN_GOOGLE_CLIENT_ID:'synthetic-client',FOVYN_GOOGLE_CLIENT_SECRET:'synthetic-client-secret',FOVYN_GOOGLE_TOKEN_KEY:Buffer.alloc(32,6).toString('base64')};
const config=calendarConfig(env,host),range={startAt:'2026-12-04T00:00:00.000Z',endAt:'2026-12-06T00:00:00.000Z',timezone:'Asia/Makassar'};
const calendar={id:'test calendar',summary:'Test Calendar',timeZone:'Asia/Makassar',primary:true,accessRole:'reader'};
const free={id:'test freebusy',summary:'Busy-only calendar',timeZone:'Asia/Makassar',accessRole:'freeBusyReader'};
const event={id:'fixture',summary:'Synthetic commitment',start:{dateTime:'2026-12-04T10:00:00+08:00'},end:{dateTime:'2026-12-04T11:00:00+08:00'}};
const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
function harness(){
 const rows=new Map(),calls=[];let grantedScope=scope,refreshError=false,failEvents=false,revokeFailed=false;
 const fetcher=async(input,init={})=>{const u=new URL(input),method=init.method??'GET';calls.push([u.hostname,u.pathname,method]);
  if(u.pathname==='/auth/v1/user'){const token=init.headers.Authorization;return token==='Bearer owner'?reply({id:owner}):token==='Bearer other'?reply({id:other}):reply({},401)}
  if(u.pathname==='/rest/v1/calendar_google_connections'){
   expect(init.headers.apikey).toBe('synthetic-secret');
   const filters=[...u.searchParams.entries()].filter(([k])=>!['select','limit','on_conflict'].includes(k));
   const matches=[...rows.values()].filter(r=>filters.every(([k,v])=>v.startsWith('eq.')?String(r[k])===v.slice(3):v.startsWith('gt.')?Date.parse(r[k])>Date.parse(v.slice(3)):false));
   if(method==='GET')return reply(matches);
   if(method==='POST'){const body=JSON.parse(init.body),key=`${body.owner_id}:${body.environment}`;if(rows.has(key))return reply([]);const row={updated_at:new Date().toISOString(),...body};rows.set(key,row);return reply([row])}
   if(method==='PATCH'){const body=JSON.parse(init.body),changed=matches.map(row=>{Object.assign(row,body);return row});return reply(changed)}
   if(method==='DELETE'){matches.forEach(r=>rows.delete(`${r.owner_id}:${r.environment}`));return reply(matches)}
  }
  if(u.hostname==='oauth2.googleapis.com'&&u.pathname==='/token'){
   const body=init.body;expect(body.get('client_secret')).toBe('synthetic-client-secret');
   if(body.get('grant_type')==='authorization_code'){expect(body.get('code_verifier')).toMatch(/^[\w-]{43}$/);expect(body.get('redirect_uri')).toBe(env.FOVYN_GOOGLE_REDIRECT_URI);return reply({access_token:'synthetic-access',refresh_token:'synthetic-refresh',scope:grantedScope})}
   expect(body.get('refresh_token')).toBe('synthetic-refresh');return refreshError?reply({error:'invalid_grant'},400):reply({access_token:'synthetic-access',scope});
  }
  if(u.pathname==='/revoke'){expect(init.body.get('token')).toBe('synthetic-refresh');return reply({},revokeFailed?503:200)}
  if(u.pathname==='/calendar/v3/users/me/calendarList')return reply({items:[calendar,free,{...calendar,id:'hidden',hidden:true}]});
  if(u.pathname==='/calendar/v3/freeBusy')return reply({calendars:{[free.id]:{busy:[{start:'2026-12-04T03:00:00Z',end:'2026-12-04T04:00:00Z'}]}}});
  if(u.pathname==='/calendar/v3/calendars/test%20calendar/events'){expect(u.searchParams.get('singleEvents')).toBe('true');expect(u.searchParams.get('showDeleted')).toBe('false');return failEvents?reply({},503):reply({items:[event,{...event,id:'cancelled',status:'cancelled'},{...event,id:'private',visibility:'private',transparency:'transparent'}]});}
  throw Error('Unexpected synthetic endpoint');
 };
 const action=(action,extra={},token='Bearer owner',context)=>calendarAction(config,{token,context,body:{action,...extra}},fetcher);
 async function connect(){const begin=await action('connect');const u=new URL(begin.authorizationUrl);expect(u.searchParams.get('scope')).toBe(scope);expect(u.searchParams.get('code_challenge_method')).toBe('S256');const state=u.searchParams.get('state');const ok=await completeCalendarAuthorization(config,{state,code:'synthetic-code'},fetcher);return {state,ok};}
 return {rows,calls,fetcher,action,connect,setScope:x=>grantedScope=x,setRefreshError:()=>refreshError=true,setEventsError:()=>failEvents=true,setRevocationError:()=>revokeFailed=true};
}

describe('Calendar OAuth configuration and lifecycle (all synthetic)',()=>{
 it('fails closed for disabled or wrong host/redirect, and never crosses Test Mode boundaries',async()=>{
  expect(calendarConfig({...env,FOVYN_GOOGLE_ENABLED:'false'},host)).toBeNull();expect(calendarConfig(env,'preview.example')).toBeNull();expect(calendarConfig({...env,FOVYN_GOOGLE_REDIRECT_URI:'https://evil.example/api/calendar-callback'},host)).toBeNull();
  const h=harness();expect(await calendarAction(null,{body:{action:'events'}},h.fetcher)).toMatchObject({status:'unconfigured',complete:false});expect(await h.action('events',range,'Bearer owner','test')).toMatchObject({status:'test-disabled',complete:false});expect(h.calls).toHaveLength(0);await expect(h.action('status',{},'Bearer invalid')).rejects.toMatchObject({status:401});
 });
 it('encrypts with authenticated owner/deployment/purpose and rejects ciphertext tampering',()=>{
  const sealed=sealCalendarSecret(config,owner,'refresh','synthetic-refresh');expect(sealed).not.toContain('synthetic-refresh');expect(openCalendarSecret(config,owner,'refresh',sealed)).toBe('synthetic-refresh');expect(()=>openCalendarSecret(config,other,'refresh',sealed)).toThrow();expect(()=>openCalendarSecret(config,owner,'verifier',sealed)).toThrow();const damaged=Buffer.from(sealed,'base64url');damaged[12]^=1;expect(()=>openCalendarSecret(config,owner,'refresh',damaged.toString('base64url'))).toThrow();
 });
 it('performs PKCE, single-use owner-bound callback, encrypted refresh and scoped selection',async()=>{
  const h=harness(),{state,ok}=await h.connect();expect(ok).toBe(true);expect(await completeCalendarAuthorization(config,{state,code:'replayed'},h.fetcher)).toBe(false);const row=[...h.rows.values()][0];expect(row.owner_id).toBe(owner);expect(row.status).toBe('connected');expect(row.flow_state_hash).toBeNull();expect(row.verifier_ciphertext).toBeNull();expect(JSON.stringify(row)).not.toContain('synthetic-refresh');expect(await h.action('events',range,'Bearer other')).toMatchObject({status:'disconnected',complete:false});const first=await h.action('events',range);expect(first.complete).toBe(false);expect(first.calendars).toHaveLength(2);expect(JSON.stringify(first)).not.toContain('synthetic-access');await expect(h.action('select',{ids:['not-listed']})).rejects.toMatchObject({status:400});await h.action('select',{ids:[calendar.id,free.id]});const result=await h.action('events',range);expect(result.complete).toBe(true);expect(result.events).toHaveLength(3);expect(result.events.find(e=>e.title==='Private commitment')?.busy).toBe(false);expect(result.events.find(e=>e.title==='Busy commitment')).toBeDefined();
 });
 it('rejects an obsolete, expired, declined or over-privileged callback',async()=>{
  const h=harness(),first=await h.action('connect'),old=new URL(first.authorizationUrl).searchParams.get('state'),second=await h.action('connect'),state=new URL(second.authorizationUrl).searchParams.get('state');expect(await completeCalendarAuthorization(config,{state:old,code:'synthetic'},h.fetcher)).toBe(false);expect(await completeCalendarAuthorization(config,{state,code:'synthetic',error:'access_denied'},h.fetcher)).toBe(false);[...h.rows.values()][0].flow_expires_at='2000-01-01T00:00:00.000Z';expect(await completeCalendarAuthorization(config,{state,code:'synthetic'},h.fetcher)).toBe(false);h.setScope(scope+' https://www.googleapis.com/auth/calendar');expect((await h.connect()).ok).toBe(false);expect((await h.action('status')).status).toBe('revoked');
 });
 it('reports incomplete or revoked access without suggesting false availability',async()=>{
  const h=harness();await h.connect();await h.action('select',{ids:[calendar.id,free.id]});h.setEventsError();expect(await h.action('events',range)).toMatchObject({complete:false,error:expect.stringContaining('unknown')});h.setRefreshError();try{await h.action('events',range);throw Error('Expected revoked error')}catch(e){expect(calendarError(e)).toMatchObject({status:409,code:'revoked'})}expect(await h.action('events',range)).toMatchObject({status:'revoked',complete:false});expect([...h.rows.values()][0].refresh_ciphertext).toBeNull();
 });
 it('disconnect revokes its own connection and clears credentials even if revoke fails',async()=>{
  const h=harness();await h.connect();expect(await h.action('disconnect',{},'Bearer other')).toMatchObject({status:'disconnected'});expect(h.rows.size).toBe(1);h.setRevocationError();expect(await h.action('disconnect')).toMatchObject({status:'disconnected',error:expect.stringContaining('could not be confirmed')});expect(h.rows.size).toBe(0);expect(await h.action('events',range)).toMatchObject({status:'disconnected',complete:false});
 });
 it('normalizes recurring instances on their absolute times and all-day local date boundaries',()=>{
  const c={id:'c',timezone:'Asia/Makassar'};expect(normalizeCalendarEvent(c,{id:'all',start:{date:'2026-12-04'},end:{date:'2026-12-05'}})).toMatchObject({allDay:true,startAt:'2026-12-03T16:00:00.000Z',endAt:'2026-12-04T16:00:00.000Z',startDate:'2026-12-04',endDateExclusive:'2026-12-05'});expect(normalizeCalendarEvent({id:'c',timezone:'America/New_York'},{id:'dst',start:{date:'2026-03-08'},end:{date:'2026-03-09'}})).toMatchObject({startAt:'2026-03-08T05:00:00.000Z',endAt:'2026-03-09T04:00:00.000Z'});expect(normalizeCalendarEvent(c,{id:'cancelled',status:'cancelled'})).toBeNull();expect(()=>normalizeCalendarEvent(c,{id:'bad',start:{date:'2026-02-30'},end:{date:'2026-03-01'}})).toThrow();
 });
});

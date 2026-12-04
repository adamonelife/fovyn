import {Component,createContext,createElement,lazy,Suspense,useContext,useState,type ComponentProps,type ComponentType,type ReactNode} from 'react';
import './route-loading.css';

type DeferredModule<T>={default:T};

/** Coalesce only static-code requests. A failed speculative request must never
 * poison the subsequent navigation; no private data or auth is cached here. */
export function retryableImport<T>(importModule:()=>Promise<T>){
 let pending:Promise<T>|undefined;
 let resolved:T|undefined;
 return {
  get resolved(){return resolved;},
  load(){
   if(pending)return pending;
   pending=Promise.resolve().then(importModule).then(module=>{resolved=module;return module;},error=>{pending=undefined;throw error;});
   return pending;
  },
 };
}

// React.lazy remembers rejected promises. A retry uses a new type while
// keeping successful modules in the same shared, code-only import cache.
const RetryContext=createContext(0);
let retrySequence=0;
function defer<T extends ComponentType<any>>(importModule:()=>Promise<DeferredModule<T>>){
 type P=ComponentProps<T>;
 const request=retryableImport(importModule);
 const versions=new Map([[0,lazy(request.load)]]);
 const View=(props:P)=>{
  const attempt=useContext(RetryContext);
  let Deferred=versions.get(attempt);
  if(!Deferred){Deferred=lazy(request.load);versions.set(attempt,Deferred);}
  return createElement(Deferred as ComponentType<P>,props);
 };
 return {View,preload:request.load};
}

export function RouteLoading(){return <div className="route-loading" role="status" aria-live="polite" aria-busy="true"><span className="route-loading-dot" aria-hidden="true"/>Loading…</div>;}

class LoadErrorBoundary extends Component<{children:ReactNode;retry:()=>void;close?:()=>void},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return{failed:true};}
 render(){return this.state.failed?<section className="route-load-error" role="alert"><h2>Couldn’t open this section</h2><p>Try again. If it still won’t open, check your connection or reopen Fovyn.</p><div><button type="button" onClick={this.props.retry}>Try again</button>{this.props.close?<button type="button" onClick={this.props.close}>Close</button>:<button type="button" onClick={()=>window.location.reload()}>Reload app</button>}</div></section>:this.props.children;}
}
function RouteAttempt({children,close,fallback}:{children:ReactNode;close?:()=>void;fallback?:ReactNode}){
 const [attempt,setAttempt]=useState(0);
 return <RetryContext.Provider value={attempt}><LoadErrorBoundary key={attempt} retry={()=>setAttempt(++retrySequence)} close={close}><Suspense fallback={fallback??<RouteLoading/>}>{children}</Suspense></LoadErrorBoundary></RetryContext.Provider>;
}
/** Keep shell/navigation mounted while a section loads. Section changes reset
 * only the relevant boundary; nested overlays can supply their own close. */
export function RouteBoundary({routeKey,children,fallback,close}:{routeKey:string;children:ReactNode;fallback?:ReactNode;close?:()=>void}){
 return <RouteAttempt key={routeKey} fallback={fallback} close={close}>{children}</RouteAttempt>;
}

const workout=defer(()=>import('./WorkoutModule'));
const goals=defer(()=>import('./GoalsModule'));
const plan=defer(()=>import('./PersonalPlanModule'));
const weekly=defer(()=>import('./WeeklyModule'));
const reading=defer(()=>import('./ReadingModule'));
const settings=defer(()=>import('./SettingsModule'));
const admin=defer(()=>import('./SuperAdminSettings'));
const trackHub=defer(()=>import('./TrackHub'));
const history=defer(()=>import('./HistoryHub'));
const search=defer(()=>import('./SearchOverlay'));
const quickCapture=defer(()=>import('./QuickCaptureEntry'));
const allLog=defer(()=>import('./AllLogModule'));
const activity=defer(()=>import('./ActivityModule'));
const alcohol=defer(()=>import('./AlcoholModule'));
const habits=defer(()=>import('./HabitsModule'));
const hobbies=defer(()=>import('./HobbiesModule'));
const metrics=defer(()=>import('./MetricsModule'));
const money=defer(()=>import('./MoneyModule'));
const notes=defer(()=>import('./NotesModule'));
const nutrition=defer(()=>import('./NutritionModule'));
const recovery=defer(()=>import('./RecoveryModule'));
const routines=defer(()=>import('./RoutinesModule'));
const sleep=defer(()=>import('./SleepModule'));
const social=defer(()=>import('./SocialModule'));
const track=defer(()=>import('./TrackModule'));
const trainingHistory=defer(()=>import('./TrainingHistorySheet'));
const exerciseLibrary=defer(()=>import('./ExerciseLibrary'));
const gymManager=defer(()=>import('./GymManager'));
const trainingTemplates=defer(()=>import('./TrainingTemplates'));
const personalBests=defer(()=>import('./PersonalBests'));
const calculator=defer(()=>import('./PersonalBests').then(module=>({default:module.E1RMCalculator})));
const forestOverview=defer(()=>import('./ForestOverview'));
const forestHero=defer(()=>import('./ForestHero'));
const forestLab=defer(()=>import('./ForestLabQA'));
const forestStyles=defer(async()=>{await import('./forestStyles');return{default:({children}:{children:ReactNode})=><>{children}</>};});

export const WorkoutModule=workout.View,GoalsModule=goals.View,PersonalPlanModule=plan.View,WeeklyModule=weekly.View,ReadingModule=reading.View,SettingsModule=settings.View,SuperAdminSettings=admin.View,TrackHub=trackHub.View,HistoryHub=history.View,SearchOverlayLive=search.View;
export const QuickCapture=quickCapture.View;
export const AllLogModule=allLog.View,ActivityModule=activity.View,AlcoholModule=alcohol.View,HabitsModule=habits.View,HobbiesModule=hobbies.View,MetricsModule=metrics.View,MoneyModule=money.View,NotesModule=notes.View,NutritionModule=nutrition.View,RecoveryModule=recovery.View,RoutinesModule=routines.View,SleepModule=sleep.View,SocialModule=social.View,TrackModule=track.View,TrainingHistorySheet=trainingHistory.View;
export const ExerciseLibrary=exerciseLibrary.View,GymManager=gymManager.View,TrainingTemplates=trainingTemplates.View,PersonalBests=personalBests.View,E1RMCalculator=calculator.View;
export const ForestOverview=forestOverview.View,ForestHero=forestHero.View,ForestLabQA=forestLab.View,ForestPresentationGate=forestStyles.View;

type Preloadable={preload:()=>Promise<unknown>};
const routes:Record<string,Preloadable[]|undefined>={
 training:[workout],weekly:[weekly],reading:[reading],goals:[goals],planning:[plan],plan:[plan],history:[history],settings:[settings],account:[settings],search:[search],log:[trackHub,allLog],all:[trackHub,allLog],activity:[activity],alcohol:[alcohol],habits:[habits],hobbies:[hobbies],metrics:[metrics],money:[money],finance:[money],notes:[notes],nutrition:[nutrition],recovery:[recovery],routines:[routines],sleep:[sleep],social:[social],manage:[track],exerciselibrary:[exerciseLibrary],gymmanager:[gymManager],trainingtemplates:[trainingTemplates],personalbests:[personalBests],e1rm:[calculator],
};

/** Pointer/focus intent may warm a nearby route, without any API calls.
 * Do not speculate on data-saving or slow cellular connections. */
function canPreload(){
 const connection=typeof navigator!=='undefined'?(navigator as Navigator&{connection?:{saveData?:boolean;effectiveType?:string}}).connection:undefined;
 return !connection?.saveData&&!['slow-2g','2g'].includes(connection?.effectiveType??'')&&(typeof navigator==='undefined'||navigator.onLine!==false);
}
export function preloadRoute(route:string){
 if(!canPreload())return;
 const targets=routes[route.toLowerCase()];
 if(targets)void Promise.allSettled(targets.map(target=>target.preload()));
}

/** The first usable Today view can optionally warm the three selected
 * shortcuts. These are code-only requests, one destination at a time;
 * never block initial rendering, wake a hidden tab, or bypass save-data.
 * Warming Training also lets the existing static cache retain its new chunk. */
export function schedulePinnedRoutePreload(preferred:readonly string[]){
 if(typeof window==='undefined'||typeof document==='undefined')return ()=>{};
 const pending=[...new Set(preferred.map(route=>route.toLowerCase()))].filter(route=>routes[route]).slice(0,3);
 let cancelled=false,idle:number|undefined,timer:number|undefined;
 function schedule(){
  if(cancelled||!pending.length||document.visibilityState==='hidden'||!canPreload())return;
  if(typeof window.requestIdleCallback==='function')idle=window.requestIdleCallback(warm,{timeout:5000});
  else timer=window.setTimeout(warm,1200);
 }
 function warm(){
  idle=undefined;timer=undefined;
  if(cancelled||document.visibilityState==='hidden'||!canPreload())return;
  const route=pending.shift();if(!route)return;
  void Promise.allSettled((routes[route]??[]).map(target=>target.preload())).then(schedule);
 }
 schedule();
 return()=>{cancelled=true;if(idle!==undefined&&typeof window.cancelIdleCallback==='function')window.cancelIdleCallback(idle);if(timer!==undefined)window.clearTimeout(timer);};
}

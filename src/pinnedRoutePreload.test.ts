import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const imported=vi.hoisted(()=>[] as string[]);
vi.mock('./WorkoutModule',()=>{imported.push('training');return{default:()=>null};});
vi.mock('./NutritionModule',()=>{imported.push('nutrition');return{default:()=>null};});
vi.mock('./ReadingModule',()=>{imported.push('reading');return{default:()=>null};});
import {schedulePinnedRoutePreload} from './lazyRoutes';

describe('pinned route idle warm-up, static modules only',()=>{
 const callbacks=new Map<number,()=>void>();let next=0;
 const connection={saveData:false,effectiveType:'4g'};
 beforeEach(()=>{
  imported.length=0;callbacks.clear();connection.saveData=false;connection.effectiveType='4g';
  vi.stubGlobal('window',{requestIdleCallback:(cb:()=>void)=>{callbacks.set(++next,cb);return next;},cancelIdleCallback:(id:number)=>callbacks.delete(id)});
  vi.stubGlobal('navigator',{connection,onLine:true});
  vi.stubGlobal('document',{visibilityState:'visible'});
 });
 afterEach(()=>vi.unstubAllGlobals());
 async function idle(){const [id,cb]=[...callbacks][0];callbacks.delete(id);cb();await vi.dynamicImportSettled();}
 it('does not warm routes when hidden, data saving, slow, or offline',()=>{
  connection.saveData=true;schedulePinnedRoutePreload(['Training']);expect(callbacks.size).toBe(0);
  connection.saveData=false;connection.effectiveType='2g';schedulePinnedRoutePreload(['Training']);expect(callbacks.size).toBe(0);
  connection.effectiveType='4g';(navigator as {onLine:boolean}).onLine=false;schedulePinnedRoutePreload(['Training']);expect(callbacks.size).toBe(0);
  (navigator as {onLine:boolean}).onLine=true;vi.stubGlobal('document',{visibilityState:'hidden'});schedulePinnedRoutePreload(['Training']);expect(callbacks.size).toBe(0);
  expect(imported).toEqual([]);
 });
 it('loads only configured routes, one per idle callback; cancellation stops the next',async()=>{
  const cancel=schedulePinnedRoutePreload(['Training','Training','Nutrition','Reading']);
  expect(imported).toEqual([]);expect(callbacks.size).toBe(1);
  await idle();expect(imported).toEqual(['training']);expect(callbacks.size).toBe(1);
  await idle();expect(imported).toEqual(['training','nutrition']);expect(callbacks.size).toBe(1);
  cancel();expect(callbacks.size).toBe(0);expect(imported).not.toContain('reading');
 });
});

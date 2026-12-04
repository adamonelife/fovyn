import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { activateDialog, dialogTabDestination, UI_BACK_EVENT } from './dialogAccessibility';
import { DialogLayer, LogSearch, Modal } from './ui';

describe('V2.4 shared modal accessibility', () => {
  it('wraps focus forwards and backwards at the boundaries', () => {
    const items = ['close', 'name', 'save'];
    expect(dialogTabDestination(items, 'save', false)).toBe('close');
    expect(dialogTabDestination(items, 'close', true)).toBe('save');
    expect(dialogTabDestination(items, 'name', false)).toBeUndefined();
    expect(dialogTabDestination(items, 'name', true)).toBeUndefined();
  });

  it('returns focus to the correct boundary when the active item is outside', () => {
    const items = ['close', 'input'];
    expect(dialogTabDestination(items, 'outside', false)).toBe('close');
    expect(dialogTabDestination(items, null, true)).toBe('input');
    expect(dialogTabDestination([], null, false)).toBeUndefined();
    expect(dialogTabDestination(['only'], 'only', true)).toBe('only');
  });

  it('provides one labelled modal boundary for legacy sheets', () => {
    const html = renderToStaticMarkup(<DialogLayer title="Log activity" close={()=>{}}><form><button>Save</button></form></DialogLayer>);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Log activity"');
    expect(html).toContain('tabindex="-1"');
    expect(html.match(/role="dialog"/g)).toHaveLength(1);
  });

  it('uses distinct accessible heading references for concurrent modal instances', () => {
    const html = renderToStaticMarkup(<><Modal eyebrow="MONEY" title="Log income" close={()=>{}}>Income</Modal><Modal eyebrow="MONEY" title="Log expense" close={()=>{}}>Expense</Modal></>);
    const refs = [...html.matchAll(/aria-labelledby="([^"]+)"/g)].map(match=>match[1]);
    expect(refs).toHaveLength(2);
    expect(new Set(refs).size).toBe(2);
    for (const ref of refs) expect(html).toContain(`id="${ref}"`);
    expect(html).toContain('aria-label="Close Log income"');
    expect(html).toContain('aria-label="Close Log expense"');
  });

  it('labels search controls independently of placeholder display and shares shell Back event', () => {
    const html = renderToStaticMarkup(<LogSearch value="" onChange={()=>{}} placeholder="Search activities"/>);
    expect(html).toContain('type="search"');
    expect(html).toContain('aria-label="Search activities"');
    expect(UI_BACK_EVENT).toBe('fovyn:ui-back');
  });

  it('keeps the background inert across nested layers, consumes busy Back and restores focus', async () => {
    // Lightweight deterministic DOM contract test. Physical browser focus and
    // keyboard/IME positioning still require real viewport verification.
    class ElementStub extends EventTarget {
      children: ElementStub[] = [];
      parentElement: ElementStub | null = null;
      style = {overflow: ''};
      inert = false;
      isConnected = true;
      tabIndex = -1;
      hidden = false;
      disabled = false;
      constructor(focusable=false) { super(); this.tabIndex=focusable?0:-1; }
      append(...children:ElementStub[]) { for(const child of children){child.parentElement=this;this.children.push(child)} }
      contains(target:unknown): boolean { return target===this||this.children.some(child=>child.contains(target)); }
      querySelectorAll():ElementStub[] { return this.children.flatMap(child=>[child,...child.querySelectorAll()]); }
      querySelector() { return null; }
      matches(selector:string) { return selector===':disabled'&&this.disabled; }
      closest(): ElementStub | null { if(this.inert||this.hidden)return this;return this.parentElement?.closest()??null; }
      getClientRects() { return this.hidden?[]:[{}]; }
      focus() { doc.activeElement=this; }
    }
    const body=new ElementStub(), page=new ElementStub(), opener=new ElementStub(true), reserved=new ElementStub(), outer=new ElementStub(), closeOuter=new ElementStub(true), saveOuter=new ElementStub(true);
    reserved.inert=true;body.style.overflow='auto';body.append(page,reserved);page.append(opener,outer);outer.append(closeOuter,saveOuter);
    const doc=Object.assign(new EventTarget(),{body,activeElement:opener as ElementStub});
    const windowStub=new EventTarget();
    vi.stubGlobal('document',doc);vi.stubGlobal('window',windowStub);vi.stubGlobal('HTMLElement',ElementStub);vi.stubGlobal('Node',ElementStub);vi.stubGlobal('getComputedStyle',()=>({visibility:'visible'}));
    const outerClose=vi.fn(),nestedClose=vi.fn();let closeAllowed=false;
    let disposeOuter:undefined|(()=>void),disposeNested:undefined|(()=>void);
    try {
      disposeOuter=activateDialog(outer as unknown as HTMLElement,{onClose:outerClose,canClose:()=>closeAllowed,previousFocus:opener as unknown as HTMLElement});
      expect(opener.inert).toBe(true);expect(reserved.inert).toBe(true);expect(body.style.overflow).toBe('hidden');expect(doc.activeElement).toBe(closeOuter);
      saveOuter.focus();const tab=Object.assign(new Event('keydown',{cancelable:true}),{key:'Tab',shiftKey:false});doc.dispatchEvent(tab);expect(tab.defaultPrevented).toBe(true);expect(doc.activeElement).toBe(closeOuter);
      const nested=new ElementStub(),closeNested=new ElementStub(true);outer.append(nested);nested.append(closeNested);saveOuter.focus();
      disposeNested=activateDialog(nested as unknown as HTMLElement,{onClose:nestedClose,canClose:()=>true,previousFocus:saveOuter as unknown as HTMLElement});
      expect(closeOuter.inert).toBe(true);expect(saveOuter.inert).toBe(true);expect(doc.activeElement).toBe(closeNested);
      const nestedBack=new Event(UI_BACK_EVENT,{cancelable:true});expect(windowStub.dispatchEvent(nestedBack)).toBe(false);expect(nestedClose).toHaveBeenCalledTimes(1);expect(outerClose).not.toHaveBeenCalled();
      disposeNested();disposeNested=undefined;outer.children=outer.children.filter(child=>child!==nested);nested.isConnected=false;await Promise.resolve();
      expect(closeOuter.inert).toBe(false);expect(saveOuter.inert).toBe(false);expect(doc.activeElement).toBe(saveOuter);expect(opener.inert).toBe(true);
      const busyBack=new Event(UI_BACK_EVENT,{cancelable:true});expect(windowStub.dispatchEvent(busyBack)).toBe(false);expect(outerClose).not.toHaveBeenCalled();
      closeAllowed=true;windowStub.dispatchEvent(new Event(UI_BACK_EVENT,{cancelable:true}));expect(outerClose).toHaveBeenCalledTimes(1);
      disposeOuter();disposeOuter=undefined;await Promise.resolve();expect(opener.inert).toBe(false);expect(reserved.inert).toBe(true);expect(body.style.overflow).toBe('auto');expect(doc.activeElement).toBe(opener);
    } finally { disposeNested?.();disposeOuter?.();await Promise.resolve();vi.unstubAllGlobals(); }
  });
});

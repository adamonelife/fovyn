import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {Camera, X} from 'lucide-react';
import {supabase} from './supabase';
import type {CatalogueFood} from './foodCatalogue';
import {barcodeFormats,normaliseBarcode} from './barcodeFormat.js';
import {DialogLayer} from './ui';
import {nativeBarcodeReply,requestNativeBarcode} from './nativeBarcodePresentation';

export type BarcodeProduct=CatalogueFood&{barcode:string};
type Detector={detect:(image:HTMLVideoElement)=>Promise<{rawValue:string;format?:string}[]>};
type DetectorConstructor={new(options:{formats:string[]}):Detector;getSupportedFormats?:()=>Promise<string[]>};
type NativeBarcodeBridge={postMessage:(message:string)=>void;addEventListener:(type:'message',listener:(event:MessageEvent<string>)=>void)=>void;removeEventListener:(type:'message',listener:(event:MessageEvent<string>)=>void)=>void};
type Props={onProduct:(product:BarcodeProduct)=>void;onClose:()=>void;findSaved?:(barcode:string)=>CatalogueFood|undefined;launchNativeOnMount?:boolean};

function missingProduct(barcode:string):BarcodeProduct{
  return {
    name:'',barcode,basisUnit:'serving',basisAmount:1,servingAmount:1,servingLabel:'1 serving',
    macros:{calories:null,protein_g:null,carbs_g:null,fat_g:null,fibre_g:null},
    source:'custom',externalId:barcode,
  };
}
export default function BarcodeScanner({onProduct,onClose,findSaved,launchNativeOnMount=false}:Props){
  const video=useRef<HTMLVideoElement>(null);
  const stream=useRef<MediaStream|null>(null);
  const mounted=useRef(true);
  const request=useRef<AbortController|null>(null);
  const lookupBusy=useRef(false);
  const nativeWaiting=useRef(false);
  const nativeAutoLaunched=useRef(false);
  const nativeWatchdog=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [nativePending,setNativePending]=useState(false);
  const [manual,setManual]=useState('');
  const [manualFormat,setManualFormat]=useState('');
  const manualMode=useRef(false);
  const [cameraAttempt,setCameraAttempt]=useState(0);
  const [cameraStatus,setCameraStatus]=useState('Opening camera…');
  const [lookupStatus,setLookupStatus]=useState('');
  const [lookupError,setLookupError]=useState('');
  const [searchedCode,setSearchedCode]=useState('');
  const [busy,setBusy]=useState(false);
  // Only the unified Android shell injects this exact-origin message channel.
  // Browser/PWA users retain the existing camera and manual barcode fallback.
  const nativeBarcode=(globalThis as typeof globalThis&{FovynNativeBarcode?:NativeBarcodeBridge}).FovynNativeBarcode;
  const launchNative=useCallback(()=>{
    if(!nativeBarcode||nativeWaiting.current||lookupBusy.current)return;
    manualMode.current=false;nativeWaiting.current=true;setNativePending(true);setCameraStatus('Opening native camera…');
    if(!requestNativeBarcode(nativeBarcode)){
      nativeWaiting.current=false;setNativePending(false);setCameraStatus('Native camera unavailable. Enter the barcode below.');
    }else if(nativeWaiting.current){
      // A missing result (e.g. Android recreating the scanner activity) must
      // not leave this web screen stuck on a disabled control indefinitely.
      nativeWatchdog.current=setTimeout(()=>{
        nativeWaiting.current=false;setNativePending(false);setCameraStatus('No scanner result received. Try again or enter the barcode.');
      },120_000);
    }
  },[nativeBarcode]);
  const stopCamera=()=>{
    stream.current?.getTracks().forEach(track=>track.stop());
    stream.current=null;
    if(video.current)video.current.srcObject=null;
  };
  const close=()=>{
    request.current?.abort();
    stopCamera();
    onClose();
  };
  const lookup=async(raw:string,format?:string)=>{
    const code=normaliseBarcode(raw,format);
    if(!code){setLookupError('Enter a valid EAN or UPC barcode. Check the digits on the packaging.');return;}
    if(lookupBusy.current)return;
    lookupBusy.current=true;
    setBusy(true);
    setManual(code);
    setManualFormat('');
    setSearchedCode(code);
    setLookupError('');
    setLookupStatus('Looking up product…');
    setCameraStatus('Camera stopped.');
    stopCamera();
    const controller=new AbortController();
    request.current=controller;
    try{
      // Saved personal records are authoritative for repeat logging and work
      // even when the catalogue is offline.
      const saved=findSaved?.(code);
      if(saved){onProduct({...saved,barcode:code});return;}
      const {data,error}=await supabase.auth.getSession();
      if(error||!data.session)throw new Error('Sign in again to look up this product.');
      if(controller.signal.aborted)return;
      const result=await fetch('/api/nutrition-barcode?barcode='+encodeURIComponent(code),{
        headers:{Authorization:'Bearer '+data.session.access_token},signal:controller.signal,
      });
      const body=await result.json().catch(()=>({}));
      if(!result.ok)throw new Error(body.error||'Could not look up this product.');
      if(!mounted.current||controller.signal.aborted)return;
      if(!body.product){
        setLookupStatus('Product not found. Add the label to your personal library.');
      }else{
        onProduct(body.product as BarcodeProduct);
      }
    }catch(reason){
      if(!mounted.current||controller.signal.aborted)return;
      setLookupStatus('');
      setLookupError(reason instanceof Error?reason.message:'Food catalogue unavailable. Try again or enter the label.');
    }finally{
      if(request.current===controller)request.current=null;
      lookupBusy.current=false;
      if(mounted.current&&!controller.signal.aborted)setBusy(false);
    }
  };
  const doLookup=useRef(lookup);
  doLookup.current=lookup;
  useEffect(()=>{
    if(!nativeBarcode)return;
    setCameraStatus('Open the native camera scanner, or enter a barcode manually.');
    const listener=(event:MessageEvent<string>)=>{
      if(!mounted.current)return;
      clearTimeout(nativeWatchdog.current);nativeWatchdog.current=undefined;
      nativeWaiting.current=false;setNativePending(false);
      const result=nativeBarcodeReply(event.data);
      if(result.kind==='found'&&!manualMode.current){
        setCameraStatus('Barcode scanned.');
        void doLookup.current(result.rawValue,result.format);
      }else if(result.kind==='message')setCameraStatus(result.message);
      else setCameraStatus('Manual entry selected. Enter the barcode below.');
    };
    nativeBarcode.addEventListener('message',listener);
    // This mount is explicitly requested by Nutrition's Scan barcode button.
    // Register the result listener first, then defer launch so StrictMode's
    // setup/cleanup replay cannot open two native camera activities.
    const timer=launchNativeOnMount&&!nativeAutoLaunched.current?window.setTimeout(()=>{
      nativeAutoLaunched.current=true;launchNative();
    },0):undefined;
    return()=>{if(timer!==undefined)clearTimeout(timer);nativeBarcode.removeEventListener('message',listener)};
  },[nativeBarcode,launchNativeOnMount,launchNative]);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{
      mounted.current=false;
      clearTimeout(nativeWatchdog.current);
      request.current?.abort();
      stopCamera();
    };
  },[]);
  useEffect(()=>{
    if(nativeBarcode)return;
    let cancelled=false;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let ownedStream:MediaStream|null=null;
    const start=async()=>{
      try{
        const NativeDetector=(globalThis as typeof globalThis&{BarcodeDetector?:DetectorConstructor}).BarcodeDetector;
        if(!NativeDetector||!navigator.mediaDevices?.getUserMedia){
          if(!cancelled)setCameraStatus('Camera scanning is unavailable in this browser. Enter the barcode below.');
          return;
        }
        const supported=NativeDetector.getSupportedFormats?await NativeDetector.getSupportedFormats():barcodeFormats;
        const formats=barcodeFormats.filter(value=>supported.includes(value));
        if(!formats.length){
          if(!cancelled)setCameraStatus('This browser cannot scan EAN/UPC codes. Enter the barcode below.');
          return;
        }
        const detector=new NativeDetector({formats});
        if(cancelled)return;
        ownedStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'}}});
        if(cancelled||manualMode.current||lookupBusy.current){ownedStream.getTracks().forEach(track=>track.stop());return;}
        stream.current=ownedStream;
        const target=video.current;
        if(!target){stopCamera();return;}
        target.srcObject=ownedStream;
        await target.play();
        if(cancelled)return;
        setCameraStatus('Point the camera at the barcode.');
        const scan=async()=>{
          if(cancelled||stream.current!==ownedStream)return;
          try{
            if(target.readyState>=2){
              const codes=await detector.detect(target);
              const found=codes.find(result=>normaliseBarcode(result.rawValue,result.format));
              if(cancelled||stream.current!==ownedStream)return;
              if(found){
                await doLookup.current(found.rawValue,found.format);
                return;
              }
            }
          }catch{
            if(cancelled||stream.current!==ownedStream)return;
            stopCamera();
            setCameraStatus('Unable to scan with this camera. Enter the barcode below.');
            return;
          }
          timer=setTimeout(scan,220);
        };
        timer=setTimeout(scan,150);
      }catch(reason){
        if(cancelled)return;
        stopCamera();
        setCameraStatus(reason instanceof DOMException&&reason.name==='NotAllowedError'?'Camera permission denied. Allow camera access or enter the barcode below.':'Camera unavailable. Enter the barcode below or retry.');
      }
    };
    setCameraStatus('Opening camera…');
    void start();
    return ()=>{
      cancelled=true;
      if(timer!==undefined)clearTimeout(timer);
      ownedStream?.getTracks().forEach(track=>track.stop());
      if(stream.current===ownedStream)stream.current=null;
    };
  },[cameraAttempt,nativeBarcode]);
  const enter=(event:FormEvent)=>{
    event.preventDefault();
    manualMode.current=true;
    void lookup(manual,manualFormat||undefined);
  };
  return <DialogLayer className="sheet-shade nutrition-shade" title="Scan barcode" close={close}>
    <section className="nutrition-editor barcode-editor">
      <button type="button" className="sheet-close" aria-label="Close barcode scanner" onClick={close}><X/></button>
      <p className="eyebrow">NUTRITION</p>
      <h2 id="barcode-title">Scan barcode</h2>
      {!nativeBarcode&&<div style={{position:'relative',width:'100%',minHeight:160,background:'#161616',borderRadius:12,overflow:'hidden'}}>
        <video ref={video} muted playsInline style={{display:'block',width:'100%',maxHeight:240,objectFit:'cover'}} aria-label="Barcode scanner camera preview"/>
        {cameraStatus==='Point the camera at the barcode.'&&<div aria-hidden="true" style={{position:'absolute',inset:'32% 8%',border:'2px solid white',borderRadius:8,pointerEvents:'none'}}/>}
      </div>}
      <p role="status" aria-live="polite">{cameraStatus}</p>
      {!busy&&cameraStatus!=='Point the camera at the barcode.'&&<button type="button" className="secondary-button" disabled={nativePending} onClick={()=>{manualMode.current=false;if(nativeBarcode)launchNative();else setCameraAttempt(value=>value+1);}} style={{minHeight:44}}><Camera size={18}/> {nativePending?'Opening camera…':nativeBarcode?'Open camera scanner':'Retry camera'}</button>}
      <form onSubmit={enter}>
        <label>Enter barcode manually
          <input value={manual} onFocus={()=>{manualMode.current=true;stopCamera();setCameraStatus('Camera stopped.');}} onChange={event=>{setManual(event.target.value);setSearchedCode('');setLookupError('');setLookupStatus('');}} inputMode="numeric" autoComplete="off" spellCheck={false} disabled={busy} placeholder="EAN or UPC"/>
        </label>
        <label>Barcode type<select value={manualFormat} onChange={event=>setManualFormat(event.target.value)} disabled={busy}><option value="">EAN / UPC-A</option><option value="upc_e">UPC-E (compressed 8 digits)</option></select></label>
        <button type="submit" className="primary-button" disabled={busy||!manual.trim()} style={{minHeight:44,width:'100%'}}>{busy?'Looking up…':'Look up product'}</button>
      </form>
      {lookupStatus&&<p role="status">{lookupStatus}</p>}
      {lookupError&&<p role="alert">{lookupError}</p>}
      {searchedCode&&!busy&&<button type="button" className="secondary-button" onClick={()=>onProduct(missingProduct(searchedCode))} style={{minHeight:44,width:'100%'}}>Enter nutrition label yourself</button>}
      <small>Product data: <a href="https://world.openfoodfacts.org/" target="_blank" rel="noreferrer">Open Food Facts</a> (ODbL), community-contributed. Check values against the package before logging.</small>
    </section>
  </DialogLayer>;
}
export {BarcodeScanner};

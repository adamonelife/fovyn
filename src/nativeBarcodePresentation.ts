type NativeBarcodeRequest={postMessage:(message:string)=>void};
type BarcodeReply={kind:'found';rawValue:string;format?:string}|{kind:'message';message:string};

/** Existing, exact-origin APK bridge protocol; no new native command. */
export function requestNativeBarcode(bridge:NativeBarcodeRequest){
 try{bridge.postMessage('scan');return true}catch{return false}
}

export function nativeBarcodeReply(data:string):BarcodeReply{
 try{
  const result=JSON.parse(data) as {status?:string;rawValue?:string;format?:string};
  if(result.status==='found'&&typeof result.rawValue==='string')return {kind:'found',rawValue:result.rawValue,format:typeof result.format==='string'?result.format:undefined};
  if(result.status==='unavailable')return {kind:'message',message:'Native camera unavailable. Retry or enter the barcode.'};
  if(result.status==='busy')return {kind:'message',message:'Camera already open. Try again after it closes, or enter the barcode.'};
  if(result.status==='cancelled')return {kind:'message',message:'Scanner closed. Retry or enter the barcode.'};
 }catch{/* unreadable native response */}
 return {kind:'message',message:'Unable to read the scanner result. Retry or enter the barcode.'};
}

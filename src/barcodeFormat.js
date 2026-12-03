// GTINs are strings; preserve leading zeros. UPC-E only expands when the
// scanner explicitly identifies the compressed format.
export const barcodeFormats = ['ean_13','ean_8','upc_a','upc_e'];
export function isValidGtin(code) {
  if (typeof code !== 'string' || !/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop();
  const sum = digits.reverse().reduce((n,d,i)=>n+d*(i%2===0?3:1),0);
  return (10-(sum%10))%10===check;
}
export function expandUpce(code) {
  if (typeof code!=='string'||!/^\d{8}$/.test(code)||!/[01]/.test(code[0])) return null;
  const [ns,a,b,c,d,e,f,check]=code;
  const body=f==='0'||f==='1'||f==='2'?ns+a+b+f+'0000'+c+d+e:
    f==='3'?ns+a+b+c+'00000'+d+e:
    f==='4'?ns+a+b+c+d+'00000'+e:
    ns+a+b+c+d+e+'0000'+f;
  const expanded=body+check;
  return isValidGtin(expanded)?expanded:null;
}
export function normaliseBarcode(raw, format) {
  if(typeof raw!=='string')return null;
  let code=raw.trim().replace(/[\s-]/g,'');
  if(format==='upc_e'){code=expandUpce(code);if(!code)return null;}
  if(!isValidGtin(code))return null;
  // A UPC-A and its EAN-13 representation identify the same product.
  return code.length===12?'0'+code:code;
}

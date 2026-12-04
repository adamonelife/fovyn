import {describe,expect,it,vi} from 'vitest';
import {nativeBarcodeReply,requestNativeBarcode} from './nativeBarcodePresentation';

describe('native barcode scanner UI protocol',()=>{
 it('uses the existing scan command and reports a bridge failure',()=>{
  const postMessage=vi.fn();expect(requestNativeBarcode({postMessage})).toBe(true);expect(postMessage).toHaveBeenCalledExactlyOnceWith('scan');
  expect(requestNativeBarcode({postMessage(){throw new Error('unavailable')}})).toBe(false);
 });
 it('retains barcode format for UPC-E and EAN/UPC normalization',()=>{
  expect(nativeBarcodeReply('{"status":"found","rawValue":"01234565","format":"upc_e"}')).toEqual({kind:'found',rawValue:'01234565',format:'upc_e'});
 });
 it('makes cancellation, busy, missing camera and malformed replies recoverable',()=>{
  expect(nativeBarcodeReply('{"status":"cancelled"}')).toMatchObject({message:expect.stringContaining('Scanner closed')});
  expect(nativeBarcodeReply('{"status":"busy"}')).toMatchObject({message:expect.stringContaining('already open')});
  expect(nativeBarcodeReply('{"status":"unavailable"}')).toMatchObject({message:expect.stringContaining('unavailable')});
  expect(nativeBarcodeReply('not JSON')).toMatchObject({message:expect.stringContaining('Unable to read')});
 });
});

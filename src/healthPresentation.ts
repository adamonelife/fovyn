/** Server import history and current on-device permission/writer state are
 * distinct. The web shell cannot verify the latter until a device is opened. */
export function healthDeviceActions(unified:boolean){
 return unified?{
  heading:'This device',primaryLabel:'Check data on this device',secondaryLabel:'Device permissions & sync settings',
  description:'A data check is read-only. Open device settings to confirm permissions and whether this installation can upload. Only use your designated primary sync writer.',
 }:{
  heading:'Primary phone',primaryLabel:'Open primary phone to sync',secondaryLabel:'Connect / permissions',
  description:'Open the existing Fovyn Health companion on your designated phone to review access and sync. This screen shows records already imported into Fovyn.',
 };
}

/** Focus and visibility often fire together when returning from Android. */
export function healthRefreshEligible(inFlight:boolean,force:boolean,lastStartedAt:number,now:number){
 return !inFlight&&(force||now-lastStartedAt>=2_000);
}

/** Late refreshes must not replace a typed draft or an already-saved revision. */
export function canReplaceHealthTargetDraft(dirty:boolean,requestRevision:number,currentRevision:number){
 return !dirty&&requestRevision===currentRevision;
}

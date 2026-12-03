import {FormEvent,useState} from 'react';
import {Eye,EyeOff,Leaf,RefreshCw} from 'lucide-react';
import {supabase} from './supabase';
import {friendlyAuthErrorKey,generatePassword,passwordIsValid,passwordPolicy,passwordRequirements} from './authValidation';
import {useTranslation} from 'react-i18next';
import type {Session} from '@supabase/supabase-js';
import {authDiagnostic,authDiagnosticMessage,reportAuthDiagnostic,withAuthDeadline,type AuthDiagnosticCode} from './authStartup';

export default function AuthHome({recovery=false,startupDiagnostic=null,onSignedIn}:{recovery?:boolean;startupDiagnostic?:AuthDiagnosticCode|null;onSignedIn?:(session:Session)=>void}={}){
  const{t}=useTranslation();
  const[mode,setMode]=useState<'signin'|'signup'>('signin');
  const[email,setEmail]=useState('');
  const[password,setPassword]=useState('');
  const[confirmationPassword,setConfirmationPassword]=useState('');
  const[showPassword,setShowPassword]=useState(false);
  const[confirmation,setConfirmation]=useState('');
  const[error,setError]=useState('');
  const[busy,setBusy]=useState(false);
  const[diagnostic,setDiagnostic]=useState<AuthDiagnosticCode|null>(null);

  const showAuthError=(error:unknown)=>{
    const code=authDiagnostic(error);reportAuthDiagnostic(code);setDiagnostic(code);
    const message=error&&typeof error==='object'&&'message' in error?String(error.message):'';
    setError(code==='credentials_invalid'||(code==='auth_service'&&message)?t(friendlyAuthErrorKey(message)):authDiagnosticMessage(code));
  };

  const signIn=async(event:FormEvent)=>{
    event.preventDefault();
    if(busy)return;
    setBusy(true);
    setError('');
    setDiagnostic(null);
    try{
      // Never submit a password while the fresh recovery client is still
      // initializing or if the native secure bridge could not be initialized.
      if(recovery){const initialized=await withAuthDeadline(supabase.auth.initialize());if(initialized.error)throw initialized.error;}
      const{data,error}=await withAuthDeadline(supabase.auth.signInWithPassword({email:email.trim(),password}));
      if(error)throw error;
      if(data.session){reportAuthDiagnostic('session_restored');onSignedIn?.(data.session)}
      else throw new Error('Sign-in returned no session');
    }catch(error){showAuthError(error);}
    finally{setBusy(false);}
  };

  const signUp=async(event:FormEvent)=>{
    event.preventDefault();
    if(busy||recovery)return;
    setError('');
    setConfirmation('');
    if(!passwordIsValid(password)){
      setError(t('auth.signUp.invalidPassword'));
      return;
    }
    if(password!==confirmationPassword){
      setError(t('auth.signUp.passwordMismatch'));
      return;
    }
    setBusy(true);
    try{const{data,error}=await withAuthDeadline(supabase.auth.signUp({email:email.trim(),password,options:{emailRedirectTo:`${location.origin}/auth/callback`}}));if(error)throw error;else if(!data.session)setConfirmation(t('auth.signUp.confirmation',{email:email.trim()}));else onSignedIn?.(data.session);}
    catch(error){showAuthError(error);}
    finally{setBusy(false);}
  };

  const changeMode=(next:'signin'|'signup')=>{
    setMode(next);
    setPassword('');
    setConfirmationPassword('');
    setShowPassword(false);
    setError('');
    setDiagnostic(null);
    setConfirmation('');
  };

  const fillGeneratedPassword=()=>{
    const generated=generatePassword();
    setPassword(generated);
    setConfirmationPassword(generated);
    setShowPassword(true);
    setError('');
  };

  return <main className="auth-home" data-fovyn-launch-state="ready">
    <section className="auth-brand">
      <img src="/brand/forbair-mark.png" alt="Fovyn growing F"/>
      <div><span>{t('brand.name')}</span><small>{t('brand.tagline')}</small></div>
    </section>
    <section className="auth-card">
      <Leaf/>
      <p className="eyebrow">{mode==='signin'?t('auth.signIn.eyebrow'):t('auth.signUp.eyebrow')}</p>
      <h1>{mode==='signin'?t('auth.signIn.title'):t('auth.signUp.title')}</h1>

      {recovery&&<p className="auth-confirmation" role="status">{startupDiagnostic?authDiagnosticMessage(startupDiagnostic):'Sign in with your existing Fovyn account. Your saved data will not be changed.'}</p>}

      <form onSubmit={mode==='signin'?signIn:signUp}>
        <label>{t('auth.email')}<input autoComplete="email" inputMode="email" type="email" required value={email} onChange={event=>setEmail(event.target.value)}/></label>
        <label>{t('auth.passwordLabel')}<span className="password-input-wrap"><input autoComplete={mode==='signin'?'current-password':'new-password'} type={showPassword?'text':'password'} required value={password} onChange={event=>setPassword(event.target.value)}/><button type="button" aria-label={showPassword?t('auth.password.hide'):t('auth.password.show')} onClick={()=>setShowPassword(!showPassword)}>{showPassword?<EyeOff/>:<Eye/>}</button></span></label>
        {mode==='signup'&&<><button type="button" className="generate-password" onClick={fillGeneratedPassword}><RefreshCw/> {password?t('auth.signUp.regenerate'):t('auth.signUp.generate')}</button><label>{t('auth.confirmPassword')}<span className="password-input-wrap"><input autoComplete="new-password" type={showPassword?'text':'password'} required value={confirmationPassword} onChange={event=>setConfirmationPassword(event.target.value)}/></span></label></>}
        {mode==='signup'&&<ul className="password-requirements" aria-label={t('auth.signUp.passwordRequirements')}>{passwordRequirements.map(requirement=><li className={requirement.test(password)?'met':''} key={requirement.key}>{t(`auth.password.${requirement.key}`,{count:passwordPolicy.minimumLength})}</li>)}</ul>}
        {error&&<p className="goal-error" role="alert">{error}{diagnostic&&<><br/><small className="auth-diagnostic">Diagnostic: {diagnostic}</small></>}</p>}
        {confirmation&&<p className="auth-confirmation" role="status">{confirmation}</p>}
        <button disabled={busy||!email.trim()||!password||(mode==='signup'&&(!passwordIsValid(password)||password!==confirmationPassword))}>{busy?(mode==='signin'?t('auth.signIn.busy'):t('auth.signUp.busy')):(mode==='signin'?t('auth.signIn.action'):t('auth.signUp.action'))}</button>
      </form>
      {recovery?<button type="button" className="auth-switch" disabled={busy} onClick={()=>location.replace('/')}>Retry saved session</button>:<button type="button" className="auth-switch" onClick={()=>changeMode(mode==='signin'?'signup':'signin')}>{mode==='signin'?t('auth.signIn.switch'):t('auth.signUp.switch')}</button>}
    </section>
  </main>;
}

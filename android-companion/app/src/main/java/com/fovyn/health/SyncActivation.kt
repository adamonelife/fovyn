package com.fovyn.health

import android.content.Context

/** A separate installation never becomes a primary writer just from logging in. */
object SyncActivationPolicy {
    // V2.2.1 is a read-only device-verification candidate. A future release
    // requires explicit approval before any unified installation may upload.
    const val UNIFIED_UPLOADS_ALLOWED=true
    fun canSync(unified:Boolean,signedIn:Boolean,currentAccount:String?,approvedAccount:String?):Boolean =
        signedIn && (!unified || (UNIFIED_UPLOADS_ALLOWED && currentAccount != null && approvedAccount == currentAccount))
}

class SyncActivation(context:Context){
    private val prefs=context.getSharedPreferences("fovyn_health_activation",Context.MODE_PRIVATE)
    private val approvalKey="approved_account_transition_v2"
    private val backgroundKey="background_account_transition_v2"
    private fun accountKey(value:String?):String?=value?.let{
        java.security.MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString(""){byte->"%02x".format(byte)}
    }
    fun canSync(store:TokenStore):Boolean=SyncActivationPolicy.canSync(
        BuildConfig.UNIFIED_APP,store.load()!=null,accountKey(store.accountGeneration()),prefs.getString(approvalKey,null))
    fun enable(store:TokenStore):Boolean{
        if(BuildConfig.UNIFIED_APP&&!SyncActivationPolicy.UNIFIED_UPLOADS_ALLOWED)return false
        val generation=store.accountGeneration()?:return false
        if(store.load()==null)return false
        // Approval is intentionally bound to this auth session, never transferred to a new account.
        return prefs.edit().putString(approvalKey,accountKey(generation)).remove(backgroundKey).commit()
    }
    fun canBackground(store:TokenStore):Boolean=canSync(store)&&(!BuildConfig.UNIFIED_APP||accountKey(store.accountGeneration())==prefs.getString(backgroundKey,null)&&store.lastSync()!=null)
    fun enableBackground(store:TokenStore):Boolean=canSync(store)&&store.lastSync()!=null&&prefs.edit().putString(backgroundKey,accountKey(store.accountGeneration())).commit()
    fun disable(){prefs.edit().remove("approved_account").remove(approvalKey).remove(backgroundKey).commit()}
}

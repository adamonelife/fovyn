package com.fovyn.health

import android.content.Context

/** A separate installation never becomes a primary writer just from logging in. */
object SyncActivationPolicy {
    fun canSync(unified:Boolean,signedIn:Boolean,currentAccount:String?,approvedAccount:String?):Boolean =
        signedIn && (!unified || (currentAccount != null && approvedAccount == currentAccount))
}

class SyncActivation(context:Context){
    private val prefs=context.getSharedPreferences("fovyn_health_activation",Context.MODE_PRIVATE)
    private fun accountKey(value:String?):String?=value?.let{
        java.security.MessageDigest.getInstance("SHA-256").digest(it.toByteArray()).joinToString(""){byte->"%02x".format(byte)}
    }
    fun canSync(store:TokenStore):Boolean=SyncActivationPolicy.canSync(
        BuildConfig.UNIFIED_APP,store.load()!=null,accountKey(store.accountGeneration()),prefs.getString("approved_account",null))
    fun enable(store:TokenStore):Boolean{
        val generation=store.accountGeneration()?:return false
        if(store.load()==null)return false
        // Approval is intentionally bound to this auth session, never transferred to a new account.
        return prefs.edit().putString("approved_account",accountKey(generation)).commit()
    }
    fun disable(){prefs.edit().remove("approved_account").commit()}
}

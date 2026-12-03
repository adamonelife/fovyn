package com.fovyn.health

import java.util.WeakHashMap

/** Supabase Auth's exact storage contract. The auxiliary user key is used by
 * the SDK even when a separate userStorage adapter is not configured. */
internal fun nativeAuthStorageName(key:String):String=when(key){
    NativeSession.STORAGE_KEY->"web_session"
    "${NativeSession.STORAGE_KEY}-code-verifier"->"web_pkce"
    "${NativeSession.STORAGE_KEY}-user"->"web_user"
    else->throw NativeAuthFailure("unsupported_storage_key")
}

/** Only fixed codes cross the bridge. Never include credential payloads or
 * exception messages, which may contain private data. */
internal class NativeAuthFailure(val code:String,cause:Throwable?=null):Exception(code,cause)

internal fun <T> authStorageOperation(action:()->T):T=try{action()}
catch(e:NativeAuthFailure){throw e}
catch(e:Exception){throw NativeAuthFailure("storage_unavailable",e)}

/** Each main-frame WebMessageListener reply proxy belongs to one document.
 * Never accept a late message from a document already replaced by navigation. */
internal class NativeAuthDocuments<T:Any>{
    var active:T?=null
        private set
    private val retired=WeakHashMap<T,Boolean>()
    fun isRetired(next:T)=retired.containsKey(next)
    fun bind(next:T){check(!isRetired(next));active=next}
    fun retire(){active?.let{retired[it]=true};active=null}
}

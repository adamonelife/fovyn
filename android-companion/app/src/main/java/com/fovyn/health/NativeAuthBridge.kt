package com.fovyn.health

import android.content.Context
import android.net.Uri
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.UUID

internal fun requestLease(request:JSONObject):String? = if(request.isNull("lease"))null else request.optString("lease","").takeIf(String::isNotBlank)

/** The wire token is decoded from JSON each time. Mutex owners are compared
 * by object identity, so use the original in-process owner after validating
 * the wire token by value. Never unlock using a deserialized token. */
internal fun requireNativeAuthLease(mutex:Mutex,activeOwner:String?,wireToken:String):String{
    if(activeOwner==null||activeOwner!=wireToken||!mutex.holdsLock(activeOwner))throw NativeAuthFailure("lease_unavailable")
    return activeOwner
}

internal val nativeAuthOperations=setOf("acquire","release","cancel","get","set","remove")
internal fun authFailureCode(error:Throwable):String=when(error){
    is NativeAuthFailure->error.code
    else->"session_unavailable"
}

/** Main-frame, exact-origin message channel. Unlike addJavascriptInterface,
 * the platform enforces its allowlist and identifies the sender's frame. */
class NativeAuthBridge private constructor(private val webView:WebView,private val context:Context){
    private val store=TokenStore(context)
    private var pageScope=newPageScope()
    private var pageEpoch=0L
    private var activeLease:String?=null
    private var activeLeaseRequest:String?=null
    private val documents=NativeAuthDocuments<JavaScriptReplyProxy>()
    private var closed=false
    private fun newPageScope()=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)

    /** Called before explicit loads, when a new document's per-frame reply
     * proxy arrives, and on Activity destruction. Never reset on a delayed
     * onPageStarted callback: its new document may already own a lease. */
    fun resetPage(){
        if(documents.active!=null)Log.d(TAG,"Retiring authentication document; lease outstanding=${activeLease!=null}")
        documents.retire()
        pageEpoch++
        pageScope.cancel()
        activeLease?.let{if(NativeAuthCoordinator.mutex.holdsLock(it))NativeAuthCoordinator.mutex.unlock(it)}
        activeLease=null
        activeLeaseRequest=null
        pageScope=newPageScope()
    }
    fun close(){
        resetPage();closed=true;pageScope.cancel()
        WebViewCompat.removeWebMessageListener(webView,NAME)
    }

    private fun receive(raw:String?,origin:Uri,isMainFrame:Boolean,reply:JavaScriptReplyProxy){
        if(closed||!isMainFrame||!permitted(origin)||raw==null||raw.length>128*1024)return
        if(documents.isRetired(reply)){Log.d(TAG,"Ignoring retired authentication document");return}
        if(documents.active!==reply){
            if(documents.active!=null)resetPage()
            documents.bind(reply)
            Log.d(TAG,"Authentication document bound")
        }
        val request=runCatching{JSONObject(raw)}.getOrNull()?:return
        val id=request.optString("id");if(id.isBlank()||id.length>80)return
        val operation=request.optString("operation").takeIf{it in nativeAuthOperations}?:"unsupported"
        val epoch=pageEpoch
        pageScope.launch{
            val result=JSONObject().put("id",id)
            Log.d(TAG,"Auth request $operation started")
            try{
                val value=when(operation){
                    "acquire"->acquire(request.optLong("timeout",-1),epoch,id)
                    "release"->{release(request.getString("lease"));JSONObject.NULL}
                    "cancel"->{if(request.optString("target")==activeLeaseRequest)activeLease?.let(::release);JSONObject.NULL}
                    "get"->access(request,epoch){store.webGet(request.getString("key"))?:JSONObject.NULL}
                    "set"->access(request,epoch){store.webSet(request.getString("key"),request.getString("value"));JSONObject.NULL}
                    "remove"->access(request,epoch){store.webRemove(request.getString("key"));JSONObject.NULL}
                    else->throw NativeAuthFailure("unsupported_operation")
                }
                result.put("ok",true).put("value",value)
                Log.d(TAG,"Auth request $operation succeeded"+(if(operation=="get")if(value==JSONObject.NULL)"; value absent" else "; value present" else ""))
            }catch(_:AcquireTimeout){Log.w(TAG,"Auth request $operation failed: lock_timeout");result.put("ok",false).put("code","lock_timeout")}
            catch(e:CancellationException){Log.d(TAG,"Auth request $operation cancelled with page lifecycle");throw e}
            catch(e:Exception){
                val code=authFailureCode(e)
                // Capture exception type/cause only. Some SDK/keystore messages
                // can contain private data; never emit messages, payloads or keys.
                Log.w(TAG,"Auth request $operation failed: $code (${e.javaClass.simpleName}/${e.cause?.javaClass?.simpleName?:"none"})")
                result.put("ok",false).put("code",code)
            }
            if(epoch==pageEpoch&&!closed){
                // Never log request or response payloads (they may contain tokens).
                runCatching{reply.postMessage(result.toString())}.onFailure{
                    Log.w(TAG,"Auth reply $operation failed: ${it.javaClass.simpleName}")
                    if(operation=="acquire")activeLease?.let(::release)
                }
            }
        }
    }

    private class AcquireTimeout:Exception()
    private suspend fun acquire(timeout:Long,epoch:Long,requestId:String):String{
        val lease=UUID.randomUUID().toString()
        var handedOff=false
        try{
            // Match the web RPC response deadline. A lock waiting behind a
            // worker must fail visibly, rather than hold startup for minutes.
            val acquired=if(timeout==0L)NativeAuthCoordinator.mutex.tryLock(lease) else withTimeoutOrNull(if(timeout<0)12_000L else timeout.coerceIn(1,12_000)){
                NativeAuthCoordinator.mutex.lock(lease);true
            }?:false
            if(!acquired)throw AcquireTimeout()
            if(epoch!=pageEpoch||closed)throw CancellationException()
            activeLease=lease;activeLeaseRequest=requestId;handedOff=true
            return lease
        }finally{
            if(!handedOff&&NativeAuthCoordinator.mutex.holdsLock(lease))NativeAuthCoordinator.mutex.unlock(lease)
        }
    }
    private fun release(lease:String){
        val owner=requireNativeAuthLease(NativeAuthCoordinator.mutex,activeLease,lease)
        activeLease=null;activeLeaseRequest=null;NativeAuthCoordinator.mutex.unlock(owner)
    }
    private suspend fun access(request:JSONObject,epoch:Long,action:()->Any):Any{
        val lease=requestLease(request)
        if(epoch!=pageEpoch||closed)throw CancellationException()
        if(lease!=null){
            requireNativeAuthLease(NativeAuthCoordinator.mutex,activeLease,lease)
            return action()
        }
        // Sign-in can write its new session outside GoTrue's refresh lock. Serialize it too.
        return withTimeoutOrNull(12_000L){NativeAuthCoordinator.mutex.withLock{
            if(epoch!=pageEpoch||closed)throw CancellationException()
            action()
        }}?:throw AcquireTimeout()
    }
    companion object {
        private const val NAME="FovynNativeAuth"
        private const val TAG="FovynNativeAuth"
        private const val HOST="fovyn-plum.vercel.app"
        private fun permitted(origin:Uri)=origin.scheme=="https"&&origin.host==HOST&&(origin.port==-1||origin.port==443)
        fun install(webView:WebView,context:Context):NativeAuthBridge?{
            if(!BuildConfig.UNIFIED_APP||!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))return null
            val bridge=NativeAuthBridge(webView,context.applicationContext)
            WebViewCompat.addWebMessageListener(webView,NAME,setOf("https://$HOST")){_,message,sourceOrigin,mainFrame,reply->
                bridge.receive(message.data,sourceOrigin,mainFrame,reply)
            }
            return bridge
        }
    }
}

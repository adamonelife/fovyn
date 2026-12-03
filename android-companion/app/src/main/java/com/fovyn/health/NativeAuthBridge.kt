package com.fovyn.health

import android.content.Context
import android.net.Uri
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
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.UUID

/** Main-frame, exact-origin message channel. Unlike addJavascriptInterface,
 * the platform enforces its allowlist and identifies the sender's frame. */
class NativeAuthBridge private constructor(private val webView:WebView,private val context:Context){
    private val store=TokenStore(context)
    private var pageScope=newPageScope()
    private var pageEpoch=0L
    private var activeLease:String?=null
    private var closed=false
    private fun newPageScope()=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)

    /** Called before each main-frame navigation and when the Activity dies. */
    fun resetPage(){
        pageEpoch++
        pageScope.cancel()
        activeLease?.let{if(NativeAuthCoordinator.mutex.holdsLock(it))NativeAuthCoordinator.mutex.unlock(it)}
        activeLease=null
        pageScope=newPageScope()
    }
    fun close(){
        resetPage();closed=true;pageScope.cancel()
        WebViewCompat.removeWebMessageListener(webView,NAME)
    }

    private fun receive(raw:String?,origin:Uri,isMainFrame:Boolean,reply:JavaScriptReplyProxy){
        if(closed||!isMainFrame||!permitted(origin)||raw==null||raw.length>128*1024)return
        val request=runCatching{JSONObject(raw)}.getOrNull()?:return
        val id=request.optString("id");if(id.isBlank()||id.length>80)return
        val epoch=pageEpoch
        pageScope.launch{
            val result=JSONObject().put("id",id)
            try{
                val value=when(request.optString("operation")){
                    "acquire"->acquire(request.optLong("timeout",-1),epoch)
                    "release"->{release(request.getString("lease"));JSONObject.NULL}
                    "get"->access(request,epoch){store.webGet(request.getString("key"))?:JSONObject.NULL}
                    "set"->access(request,epoch){store.webSet(request.getString("key"),request.getString("value"));JSONObject.NULL}
                    "remove"->access(request,epoch){store.webRemove(request.getString("key"));JSONObject.NULL}
                    else->throw IllegalArgumentException("Unsupported authentication operation")
                }
                result.put("ok",true).put("value",value)
            }catch(_:AcquireTimeout){result.put("ok",false).put("code","lock_timeout")}
            catch(e:CancellationException){throw e}
            catch(_:Exception){result.put("ok",false).put("code","session_unavailable")}
            if(epoch==pageEpoch&&!closed){
                // Never log request or response payloads (they may contain tokens).
                runCatching{reply.postMessage(result.toString())}.onFailure{
                    if(request.optString("operation")=="acquire")activeLease?.let(::release)
                }
            }
        }
    }

    private class AcquireTimeout:Exception()
    private suspend fun acquire(timeout:Long,epoch:Long):String{
        val lease=UUID.randomUUID().toString()
        var handedOff=false
        try{
            val acquired=if(timeout==0L)NativeAuthCoordinator.mutex.tryLock(lease) else withTimeoutOrNull(if(timeout<0)120_000L else timeout.coerceIn(1,120_000)){
                NativeAuthCoordinator.mutex.lock(lease);true
            }?:false
            if(!acquired)throw AcquireTimeout()
            if(epoch!=pageEpoch||closed)throw CancellationException()
            activeLease=lease;handedOff=true
            return lease
        }finally{
            if(!handedOff&&NativeAuthCoordinator.mutex.holdsLock(lease))NativeAuthCoordinator.mutex.unlock(lease)
        }
    }
    private fun release(lease:String){
        if(activeLease!=lease||!NativeAuthCoordinator.mutex.holdsLock(lease))throw IllegalStateException()
        activeLease=null;NativeAuthCoordinator.mutex.unlock(lease)
    }
    private suspend fun access(request:JSONObject,epoch:Long,action:()->Any):Any{
        val lease=request.optString("lease","")
        if(epoch!=pageEpoch||closed)throw CancellationException()
        if(lease.isNotBlank()){
            check(activeLease==lease&&NativeAuthCoordinator.mutex.holdsLock(lease))
            return action()
        }
        // Sign-in can write its new session outside GoTrue's refresh lock. Serialize it too.
        return NativeAuthCoordinator.mutex.withLock{
            if(epoch!=pageEpoch||closed)throw CancellationException()
            action()
        }
    }
    companion object {
        private const val NAME="FovynNativeAuth"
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

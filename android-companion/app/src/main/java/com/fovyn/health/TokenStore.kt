package com.fovyn.health

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Unified WebView and Health sync share one server-issued, encrypted session. */
class TokenStore(context:Context){
    private val appContext=context.applicationContext
    private val prefs=context.getSharedPreferences("fovyn_health",Context.MODE_PRIVATE)
    private val alias="fovyn_health_auth"
    val deviceId:String get()=prefs.getString("device_id",null)?:UUID.randomUUID().toString().also{prefs.edit().putString("device_id",it).apply()}
    fun save(tokens:AuthTokens){
        check(!BuildConfig.UNIFIED_APP){"Use the Fovyn web sign-in"}
        val raw=JSONObject().put("access",tokens.accessToken).put("refresh",tokens.refreshToken).put("expires",tokens.expiresAt).toString()
        val before=accountGeneration()
        writeEncrypted("tokens",raw)
        if(before!=null&&before!=accountGeneration())clearSyncStatus()
    }
    fun load():AuthTokens?=if(BuildConfig.UNIFIED_APP)readEncrypted("web_session")?.let{runCatching{NativeSession.parse(it).tokens}.getOrNull()}else runCatching{
        val j=JSONObject(readEncrypted("tokens")?:throw IllegalStateException())
        AuthTokens(j.getString("access"),j.getString("refresh"),j.getLong("expires"))
    }.getOrNull()
    /** Session identity is correlation only; the API independently validates the signed bearer token. */
    fun accountGeneration():String?=load()?.let{NativeSession.identity(it.accessToken)}
    fun unifiedSyncAllowed():Boolean=!BuildConfig.UNIFIED_APP||SyncActivation(appContext).canSync(this)
    fun webGet(key:String):String?=authStorageOperation{readEncryptedStrict(nativeAuthStorageName(key))}
    fun webSet(key:String,value:String):Unit=authStorageOperation{
        check(BuildConfig.UNIFIED_APP)
        if(key==NativeSession.STORAGE_KEY){
            try{NativeSession.parse(value)}catch(e:Exception){throw NativeAuthFailure("invalid_session",e)}
            val before=accountGeneration()
            writeEncrypted("web_session",value)
            if(before!=accountGeneration()){clearSyncStatus();stopUnifiedSync()}
        }else writeEncrypted(nativeAuthStorageName(key),value)
        Unit
    }
    fun webRemove(key:String):Unit=authStorageOperation{
        check(BuildConfig.UNIFIED_APP)
        if(key==NativeSession.STORAGE_KEY)clear() else check(prefs.edit().remove(nativeAuthStorageName(key)).commit())
    }
    fun saveRefreshed(raw:JSONObject, expected:String?):AuthTokens{
        val normalized=NativeSession.normalize(raw)
        val next=NativeSession.parse(normalized.toString())
        if(expected==null||NativeSession.identity(next.tokens.accessToken)!=expected||accountGeneration()!=expected)throw IllegalStateException("Fovyn account changed; sign in again")
        if(BuildConfig.UNIFIED_APP)webSet(NativeSession.STORAGE_KEY,normalized.toString())else save(next.tokens)
        return next.tokens
    }
    fun clear(){check(prefs.edit().remove("tokens").remove("web_session").remove("web_pkce").remove("web_user").remove("last_sync").remove("last_outcome").remove("last_error").commit());stopUnifiedSync()}
    private fun stopUnifiedSync(){if(BuildConfig.UNIFIED_APP){SyncActivation(appContext).disable();runCatching{SyncScheduler.cancel(appContext)}}}
    private fun clearSyncStatus(){check(prefs.edit().remove("last_sync").remove("last_outcome").remove("last_error").commit())}
    fun setLastSync(value:String)=prefs.edit().putString("last_sync",value).apply()
    fun lastSync():String?=prefs.getString("last_sync",null)
    fun setLastOutcome(value:String)=prefs.edit().putString("last_outcome",value).apply()
    fun lastOutcome():String?=prefs.getString("last_outcome",null)
    fun setLastError(value:String?)=prefs.edit().apply{if(value==null)remove("last_error")else putString("last_error",value)}.apply()
    fun lastError():String?=prefs.getString("last_error",null)
    @Synchronized private fun writeEncrypted(name:String,value:String){
        val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key())
        val packed=cipher.iv+cipher.doFinal(value.toByteArray(Charsets.UTF_8))
        check(prefs.edit().putString(name,Base64.encodeToString(packed,Base64.NO_WRAP)).commit())
    }
    @Synchronized private fun readEncryptedStrict(name:String):String?{
        // A fresh installation is distinct from a damaged/locked keystore.
        // Do not generate a key or contact AndroidKeyStore if no value exists.
        val value=prefs.getString(name,null)?:return null
        val packed=Base64.decode(value,Base64.NO_WRAP);val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        require(packed.size>=12+16)
        cipher.init(Cipher.DECRYPT_MODE,key(create=false),GCMParameterSpec(128,packed.copyOfRange(0,12)))
        return String(cipher.doFinal(packed.copyOfRange(12,packed.size)),Charsets.UTF_8)
    }
    private fun readEncrypted(name:String):String?=runCatching{readEncryptedStrict(name)}.getOrNull()
    private fun key(create:Boolean=true):SecretKey=synchronized(NativeAuthCoordinator){
        val ks=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
        (ks.getEntry(alias,null) as? KeyStore.SecretKeyEntry)?.secretKey
            ?:if(create)KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply{init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())}.generateKey()
            else throw IllegalStateException("Encrypted session key unavailable")
    }
}


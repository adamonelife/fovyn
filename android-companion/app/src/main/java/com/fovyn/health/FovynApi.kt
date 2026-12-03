package com.fovyn.health

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class FovynApi(private val store:TokenStore){
    private val client=OkHttpClient.Builder().callTimeout(45,TimeUnit.SECONDS).build()
    private val jsonType="application/json".toMediaType()
    suspend fun signIn(email:String,password:String):AuthTokens=withContext(Dispatchers.IO){
        NativeAuthCoordinator.mutex.withLock{
            check(!BuildConfig.UNIFIED_APP){"Sign in through Fovyn"}
            val body=JSONObject().put("email",email.trim()).put("password",password).toString().toRequestBody(jsonType)
            val request=Request.Builder().url("${BuildConfig.SUPABASE_URL}/auth/v1/token?grant_type=password").header("apikey",BuildConfig.SUPABASE_PUBLISHABLE_KEY).post(body).build()
            NativeSession.parse(NativeSession.normalize(executeTokens(request)).toString()).tokens.also(store::save)
        }
    }
    private fun refresh(refreshToken:String,expected:String):AuthTokens{
        val body=JSONObject().put("refresh_token",refreshToken).toString().toRequestBody(jsonType)
        try{return store.saveRefreshed(executeTokens(Request.Builder().url("${BuildConfig.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token").header("apikey",BuildConfig.SUPABASE_PUBLISHABLE_KEY).post(body).build()),expected)}
        catch(e:InvalidSessionException){if(store.accountGeneration()==expected)store.clear();throw e}
    }
    private class InvalidSessionException:IOException("Fovyn sign-in expired. Sign in again.")
    private fun executeTokens(request:Request):JSONObject=client.newCall(request).execute().use{r->val text=r.body?.string().orEmpty();if(!r.isSuccessful){if(r.code in listOf(400,401,403))throw InvalidSessionException();throw IOException("Fovyn authentication service unavailable")};JSONObject(text)}
    suspend fun sync(snapshot:HealthSnapshot,expectedAccountGeneration:String?=null):SyncOutcome=withContext(Dispatchers.IO){NativeAuthCoordinator.mutex.withLock{
        // Bind the already-read Health Connect snapshot to the account/session
        // which initiated the read; a subsequent login cannot redirect it.
        if(BuildConfig.UNIFIED_APP&&expectedAccountGeneration==null)throw IOException("Sign in before synchronising")
        val expected=expectedAccountGeneration?:store.accountGeneration()?:throw IOException("Sign in first")
        if(store.accountGeneration()!=expected)throw IOException("Fovyn account changed; sign in again")
        if(!store.unifiedSyncAllowed())throw IOException("Fovyn health sync is paused")
        var tokens=store.load()?:throw IOException("Sign in first")
        if(tokens.expiresAt<System.currentTimeMillis()+60_000)tokens=refresh(tokens.refreshToken,expected)
        fun request(token:String):Request{
            if(store.accountGeneration()!=expected||!store.unifiedSyncAllowed())throw IOException("Fovyn account changed or health sync is paused")
            return Request.Builder().url("${BuildConfig.SUPABASE_URL}/functions/v1/health-sync").header("apikey",BuildConfig.SUPABASE_PUBLISHABLE_KEY).header("authorization","Bearer $token").post(snapshot.toJson().toString().toRequestBody(jsonType)).build()
        }
        var response=client.newCall(request(tokens.accessToken)).execute()
        if(response.code==401){response.close();tokens=refresh(tokens.refreshToken,expected);response=client.newCall(request(tokens.accessToken)).execute()}
        response.use{r->
            val text=r.body?.string().orEmpty()
            if(!r.isSuccessful)throw IOException(runCatching{JSONObject(text).optString("error")}.getOrDefault("Sync failed"))
            val j=JSONObject(text)
            val countsJson=j.optJSONObject("counts")?:JSONObject()
            val counts=countsJson.keys().asSequence().associateWith{countsJson.optInt(it)}
            if(store.accountGeneration()!=expected)throw IOException("Fovyn account changed; sign in again")
            SyncOutcome(j.optString("synced_at",java.time.Instant.now().toString()),j.optString("sync_status","success"),counts).also{
                store.setLastSync(it.syncedAt)
                store.setLastOutcome(it.status)
                store.setLastError(null)
            }
        }
    }}
}


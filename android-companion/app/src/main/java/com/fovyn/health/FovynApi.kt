package com.fovyn.health

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONArray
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
    private fun verifyUnifiedCoverage(snapshot:HealthSnapshot,token:String,expected:String){
        val owner=expected.substringBefore(':')
        fun rows(table:String,fields:String,filters:Map<String,String>,limit:Int):JSONArray{
            val url="${BuildConfig.SUPABASE_URL}/rest/v1/$table".toHttpUrl().newBuilder()
                .addQueryParameter("select",fields).addQueryParameter("owner_id","eq.$owner")
                .addQueryParameter("is_test","eq.false").addQueryParameter("limit",limit.toString())
            filters.forEach{(k,v)->url.addQueryParameter(k,v)}
            val request=Request.Builder().url(url.build()).header("apikey",BuildConfig.SUPABASE_PUBLISHABLE_KEY)
                .header("authorization","Bearer $token").header("Prefer","count=exact").get().build()
            return client.newCall(request).execute().use{r->
                if(!r.isSuccessful)throw IOException("Could not verify existing health records. No data uploaded.")
                val result=JSONArray(r.body?.string().orEmpty())
                val count=r.header("Content-Range")?.substringAfterLast('/')?.toIntOrNull()
                if(count==null||count!=result.length()||result.length()>=limit)throw IOException("Could not verify complete health coverage. No data uploaded.")
                result
            }
        }
        val zone=java.time.ZoneId.of("Asia/Makassar")
        val start=java.time.Instant.parse(snapshot.windowStart).atZone(zone).toLocalDate()
        val end=java.time.Instant.parse(snapshot.windowEnd).atZone(zone).toLocalDate()
        val exercises=rows("health_exercise_sessions","source_record_id",mapOf("provider" to "eq.health_connect","deleted_at" to "is.null","and" to "(started_at.gte.${snapshot.windowStart},started_at.lt.${snapshot.windowEnd})"),501)
        val sleep=rows("health_sleep_sessions","source_record_id",mapOf("provider" to "eq.health_connect","deleted_at" to "is.null","started_at" to "lt.${snapshot.windowEnd}","ended_at" to "gt.${snapshot.windowStart}"),101)
        val dates=mapOf("and" to "(local_date.gte.$start,local_date.lt.$end)")
        val daily=rows("health_daily_summaries","local_date,actual_steps,active_calories,total_calories",dates,33)
        val heart=rows("health_heart_rate_summaries","local_date,sample_count",dates,33)
        verifyUnifiedSnapshot(snapshot,exercises,sleep,daily,heart)
    }
    suspend fun sync(snapshot:HealthSnapshot,expectedAccountGeneration:String?=null):SyncOutcome=withContext(Dispatchers.IO){NativeAuthCoordinator.mutex.withLock{
        // Bind the already-read Health Connect snapshot to the account/session
        // which initiated the read; a subsequent login cannot redirect it.
        if(BuildConfig.UNIFIED_APP&&expectedAccountGeneration==null)throw IOException("Sign in before synchronising")
        val expected=expectedAccountGeneration?:store.accountGeneration()?:throw IOException("Sign in first")
        if(store.accountGeneration()!=expected)throw IOException("Fovyn account changed; sign in again")
        if(!store.unifiedSyncAllowed())throw IOException("Fovyn health sync is paused")
        var tokens=store.load()?:throw IOException("Sign in first")
        if(tokens.expiresAt<System.currentTimeMillis()+60_000)tokens=refresh(tokens.refreshToken,expected)
        if(BuildConfig.UNIFIED_APP)verifyUnifiedCoverage(snapshot,tokens.accessToken,expected)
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


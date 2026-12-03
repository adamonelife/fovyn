package com.fovyn.health

import kotlinx.coroutines.sync.Mutex
import org.json.JSONObject
import java.util.Base64
import java.util.UUID

/** The shared lock prevents concurrent use of a rotating Supabase refresh token. */
object NativeAuthCoordinator { val mutex=Mutex() }

data class NativeSession(val tokens:AuthTokens,val identity:String){
    companion object {
        const val STORAGE_KEY="fovyn-unified-auth"
        /** Correlation only. Supabase validates the signed token on every API call. */
        fun identity(accessToken:String):String?=runCatching{
            val segments=accessToken.split('.')
            require(segments.size==3)
            val claims=JSONObject(String(Base64.getUrlDecoder().decode(segments[1]),Charsets.UTF_8))
            val sub=UUID.fromString(claims.getString("sub")).toString()
            val session=UUID.fromString(claims.getString("session_id")).toString()
            "$sub:$session"
        }.getOrNull()

        fun parse(value:String):NativeSession{
            val j=JSONObject(value)
            val access=j.getString("access_token")
            val refresh=j.getString("refresh_token")
            require(access.isNotBlank()&&refresh.isNotBlank())
            val identity=identity(access)?:throw IllegalArgumentException("Missing session identity")
            require(UUID.fromString(j.getJSONObject("user").getString("id")).toString()==identity.substringBefore(':'))
            val expires=j.getLong("expires_at")
            require(expires>0&&expires<Long.MAX_VALUE/1000)
            return NativeSession(AuthTokens(access,refresh,expires*1000),identity)
        }
        fun normalize(response:JSONObject,nowSeconds:Long=System.currentTimeMillis()/1000):JSONObject{
            val result=JSONObject(response.toString())
            if(result.optLong("expires_at",0)<=0)result.put("expires_at",nowSeconds+result.optLong("expires_in",3600))
            return result
        }
    }
}

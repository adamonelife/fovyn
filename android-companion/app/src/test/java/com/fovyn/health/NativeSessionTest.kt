package com.fovyn.health

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.Base64

class NativeSessionTest {
    private val user="00000000-0000-4000-8000-000000000001"
    private val session="00000000-0000-4000-8000-000000000002"
    private fun jwt(sub:String=user,id:String=session,exp:Int=100):String{
        val claims=JSONObject().put("sub",sub).put("session_id",id).put("exp",exp)
        return "header.${Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toString().toByteArray())}.signature"
    }
    private fun json(access:String=jwt(),uid:String=user)=JSONObject().put("access_token",access).put("refresh_token","fixture").put("expires_at",100).put("user",JSONObject().put("id",uid))
    @Test fun generationSurvivesRefreshButNotNewLogin(){
        assertEquals(NativeSession.identity(jwt()),NativeSession.identity(jwt(exp=200)))
        assertNotEquals(NativeSession.identity(jwt()),NativeSession.identity(jwt(id=user)))
    }
    @Test fun rejectsMixedAccountSession(){
        val result=runCatching{NativeSession.parse(json(uid=session).toString())}
        assertTrue(result.isFailure)
    }
    @Test fun normalizesExpiryFromRefreshResponse(){
        val response=json().apply{remove("expires_at");put("expires_in",3600)}
        assertEquals(3700000L,NativeSession.parse(NativeSession.normalize(response,100).toString()).tokens.expiresAt)
    }
    @Test fun webLogoutAndWorkerRefreshAreSerialized()=runBlocking{
        val started=CompletableDeferred<Unit>();val finish=CompletableDeferred<Unit>();val order=mutableListOf<String>()
        val worker=launch{NativeAuthCoordinator.mutex.withLock{order.add("worker");started.complete(Unit);finish.await();order.add("worker done")}}
        started.await()
        val logout=launch{NativeAuthCoordinator.mutex.withLock{order.add("logout")}}
        assertFalse(NativeAuthCoordinator.mutex.tryLock())
        finish.complete(Unit);worker.join();logout.join()
        assertEquals(listOf("worker","worker done","logout"),order)
    }
}

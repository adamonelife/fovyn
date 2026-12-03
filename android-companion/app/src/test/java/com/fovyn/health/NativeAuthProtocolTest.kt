package com.fovyn.health

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test

class NativeAuthProtocolTest {
    @Test fun absentAndLegacyNullLeasesAreNotLockOwners(){
        assertNull(requestLease(JSONObject("{}")))
        assertNull(requestLease(JSONObject("{\"lease\":null}")))
        assertNull(requestLease(JSONObject("{\"lease\":\"\"}")))
    }
    @Test fun explicitLeaseTokenRemainsBound(){
        assertEquals("actual-token",requestLease(JSONObject("{\"lease\":\"actual-token\"}")))
    }
    @Test fun supabaseAuxiliaryStorageKeysAreRecognized(){
        assertEquals("web_session",nativeAuthStorageName(NativeSession.STORAGE_KEY))
        assertEquals("web_pkce",nativeAuthStorageName("${NativeSession.STORAGE_KEY}-code-verifier"))
        assertEquals("web_user",nativeAuthStorageName("${NativeSession.STORAGE_KEY}-user"))
        val error=runCatching{nativeAuthStorageName("arbitrary-key")}.exceptionOrNull()
        assertEquals("unsupported_storage_key",authFailureCode(error!!))
    }
    @Test fun missingValueAndStoreFailureRemainDistinct(){
        assertNull(authStorageOperation<String?>{null})
        val e=runCatching{authStorageOperation{throw IllegalStateException("sensitive fixture")}}.exceptionOrNull()!!
        assertEquals("storage_unavailable",authFailureCode(e))
        assertEquals("storage_unavailable",e.message)
        assertTrue(e.cause is IllegalStateException)
    }
    @Test fun lateMessagesCannotRebindRetiredDocument(){
        val pages=NativeAuthDocuments<Any>();val first=Any();val second=Any()
        pages.bind(first);assertFalse(pages.isRetired(first))
        pages.retire();assertTrue(pages.isRetired(first));assertNull(pages.active)
        pages.bind(second);assertFalse(pages.isRetired(second));assertEquals(second,pages.active)
        assertTrue(runCatching{pages.bind(first)}.isFailure);assertEquals(second,pages.active)
    }
    @Test fun onlyFixedSafeDiagnosticsAreForwarded(){
        assertEquals("session_missing",authDiagnosticCode("FOVYN_AUTH_DIAGNOSTIC:session_missing"))
        assertEquals("storage_unavailable",authDiagnosticCode("FOVYN_AUTH_DIAGNOSTIC:storage_unavailable"))
        assertNull(authDiagnosticCode("FOVYN_AUTH_DIAGNOSTIC:arbitrary message"))
        assertNull(authDiagnosticCode("FOVYN_AUTH_DIAGNOSTIC:session_restored extra text"))
        assertNull(authDiagnosticCode("arbitrary browser text"))
    }
}

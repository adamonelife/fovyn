package com.fovyn.health

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
}

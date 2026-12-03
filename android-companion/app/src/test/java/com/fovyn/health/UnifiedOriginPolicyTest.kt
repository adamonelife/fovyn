package com.fovyn.health

import org.junit.Assert.*
import org.junit.Test

class UnifiedOriginPolicyTest {
    @Test fun trustsOnlyCanonicalHttpsOrigin() {
        assertTrue(UnifiedOriginPolicy.isTrusted("https://fovyn-plum.vercel.app/"))
        assertTrue(UnifiedOriginPolicy.isTrusted("https://fovyn-plum.vercel.app:443/auth/callback?code=test"))
        listOf("http://fovyn-plum.vercel.app", "https://fovyn-plum.vercel.app:444/", "https://fovyn-plum.vercel.app.example.com/", "https://evil.example/fovyn-plum.vercel.app", "https://evil.example@fovyn-plum.vercel.app/", "file:///somewhere", "javascript:alert(1)", "https://fovyn-plum.vercel.app@evil.example", null).forEach { assertFalse(it, UnifiedOriginPolicy.isTrusted(it)) }
    }
    @Test fun onlyRecognisesTwoExactHealthActions() {
        assertEquals("permissions", UnifiedOriginPolicy.healthAction("fovyn-health://permissions"))
        assertEquals("sync", UnifiedOriginPolicy.healthAction("fovyn-health://sync"))
        listOf("fovyn-health://sync/extra", "fovyn-health://sync?account=x", "fovyn-health://sync:1", "fovyn-health://sync#account", "fovyn-health://logout", "fovyn-health://host@sync").forEach { assertNull(UnifiedOriginPolicy.healthAction(it)) }
    }
    @Test fun externalBrowserAcceptsOnlyHttps() {
        assertTrue(UnifiedOriginPolicy.isExternalHttps("https://openlibrary.org/book/1"))
        listOf("http://example.com", "intent://x", "javascript:alert(1)", "file:///tmp/data", "https://a@b.com").forEach { assertFalse(UnifiedOriginPolicy.isExternalHttps(it)) }
    }
}

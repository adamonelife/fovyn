package com.fovyn.health

import java.net.URI

/** Pure trust-boundary helpers shared by WebView and unit tests. */
object UnifiedOriginPolicy {
    const val ORIGIN = "https://fovyn-plum.vercel.app"
    private fun parse(value: String?): URI? = runCatching { URI(value ?: "") }.getOrNull()

    fun isTrusted(value: String?): Boolean = parse(value)?.let {
        it.scheme.equals("https", true) && it.host.equals("fovyn-plum.vercel.app", true)
            && it.userInfo == null && (it.port == -1 || it.port == 443)
    } ?: false

    fun isExternalHttps(value: String?): Boolean = parse(value)?.let {
        it.scheme.equals("https", true) && it.host != null && it.userInfo == null
    } ?: false

    fun healthAction(value: String?): String? = parse(value)?.let {
        if (it.scheme == "fovyn-health" && it.host in setOf("sync", "permissions")
            && it.userInfo == null && it.port == -1 && it.path.orEmpty().isEmpty()
            && it.query == null && it.fragment == null) it.host else null
    }
}

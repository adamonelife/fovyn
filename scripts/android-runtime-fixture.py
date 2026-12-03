"""Prepare a disposable debug APK for real WebView integration tests.

Run only after building the checkout's Vite frontend with the synthetic
https://runtime.invalid Supabase URL. The runner checkout alone is modified;
no fixture or interception code is compiled into a release APK.
"""
import shutil
from pathlib import Path

root = Path(__file__).resolve().parent.parent
app = root / "android-companion/app"
activity = app / "src/unified/java/com/fovyn/health/UnifiedActivity.kt"
target = app / "src/debug/assets/fovyn-runtime"
dist = root / "dist"
assert (dist / "index.html").is_file()
assert any(b"https://runtime.invalid" in p.read_bytes() for p in (dist / "assets").glob("*.js")), "Not a synthetic-only frontend build"
shutil.copytree(dist, target, dirs_exist_ok=False, ignore=shutil.ignore_patterns("server"))
code = activity.read_text()
needle = "web.webViewClient = object : WebViewClient() {"
assert code.count(needle) == 1 and "RuntimeFixture" not in code
code = code.replace(needle, needle + '''
            override fun shouldInterceptRequest(view:WebView,request:WebResourceRequest):WebResourceResponse = RuntimeFixture.intercept(applicationContext,request)
''')
needle = "super.onCreate(savedInstanceState)"
assert code.count(needle) == 1
code = code.replace(needle, needle + "\n        RuntimeFixture.seedIfRequested(applicationContext)")
activity.write_text(code)
(activity.parent / "RuntimeFixture.kt").write_text(r'''package com.fovyn.health

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.util.Base64

/** Generated in a disposable CI checkout ONLY. No live network is allowed. */
object RuntimeFixture {
    private const val owner="00000000-0000-4000-8000-000000000001"
    private const val session="00000000-0000-4000-8000-000000000002"
    private const val webOrigin="https://fovyn-plum.vercel.app"
    private val headers=mapOf("Access-Control-Allow-Origin" to webOrigin,
        "Access-Control-Allow-Methods" to "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers" to "authorization, apikey, content-type, x-client-info, x-supabase-api-version, x-fovyn-environment, x-fovyn-data-context, prefer, range, range-unit", "Cache-Control" to "no-store")
    private fun response(mime:String, bytes:ByteArray, status:Int=200) = WebResourceResponse(mime,"UTF-8",status,
        if(status==200) "OK" else if(status==400) "Bad Request" else "Unavailable",headers,ByteArrayInputStream(bytes))
    private fun json(value:String,status:Int=200)=response("application/json",value.toByteArray(),status)
    private fun user()=JSONObject().put("id",owner).put("aud","authenticated").put("role","authenticated")
        .put("email","runtime-test@example.invalid").put("app_metadata",JSONObject()).put("user_metadata",JSONObject())
        .put("created_at","2026-01-01T00:00:00Z")
    private fun payload(expired:Boolean=false):JSONObject {
        val exp=System.currentTimeMillis()/1000 + if(expired) -3600 else 3600
        val claims=JSONObject().put("sub",owner).put("session_id",session).put("exp",exp).put("aud","authenticated").put("role","authenticated")
        val encoded=Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toString().toByteArray())
        // Not a real credential; requests containing it cannot leave this fixture.
        return JSONObject().put("access_token","eyJhbGciOiJub25lIn0.$encoded.c3ludGhldGlj")
            .put("refresh_token","synthetic-refresh-not-a-real-token").put("token_type","bearer")
            .put("expires_at",exp).put("expires_in",3600).put("user",user())
    }
    fun seedIfRequested(context:Context) {
        check(BuildConfig.DEBUG && BuildConfig.UNIFIED_APP)
        // WebViewClient covers page requests; service workers have a separate
        // network path, so explicitly block that in this disposable process.
        android.webkit.ServiceWorkerController.getInstance().serviceWorkerWebSettings.blockNetworkLoads=true
        val marker=File(context.filesDir,"fovyn-runtime-expired")
        if(marker.exists()) {
            check(marker.delete())
            TokenStore(context).webSet(NativeSession.STORAGE_KEY,payload(true).toString())
        }
    }
    fun intercept(context:Context,request:WebResourceRequest):WebResourceResponse {
        check(BuildConfig.DEBUG && BuildConfig.UNIFIED_APP)
        val url=request.url
        if(url.scheme=="https" && url.host=="fovyn-plum.vercel.app" && (url.port==-1 || url.port==443) && request.method=="GET") {
            val name=url.path?.trimStart('/')?.ifBlank { "index.html" } ?: "index.html"
            if(name=="sw.js")return json("{}",503)
            if(name.split('/').none { it==".." }) {
                val mime=when(name.substringAfterLast('.')) {
                    "html"->"text/html"; "js"->"application/javascript"; "css"->"text/css"; "png"->"image/png";
                    "jpg","jpeg"->"image/jpeg"; "svg"->"image/svg+xml"; "webp"->"image/webp";
                    "woff2"->"font/woff2"; "json","webmanifest"->"application/json"; else->"application/octet-stream"
                }
                runCatching { context.assets.open("fovyn-runtime/$name").use { response(mime,it.readBytes()) } }.getOrNull()?.let { return it }
            }
        }
        if(url.scheme=="https" && url.host=="runtime.invalid") {
            if(request.method=="OPTIONS")return json("{}")
            return when(url.path){
                "/auth/v1/token"->if(url.getQueryParameter("grant_type")=="password") json(payload().toString()) else json("{\"code\":\"refresh_token_not_found\",\"msg\":\"Invalid Refresh Token: Refresh Token Not Found\"}",400)
                "/auth/v1/user"->json(user().toString())
                "/auth/v1/logout"->json("{}")
                else->if(url.path?.startsWith("/rest/v1/rpc/")==true)json("false") else json("[]")
            }
        }
        // Block all unrecognised requests, including any production API call.
        return json("{\"message\":\"Runtime fixture blocks network\"}",503)
    }
}
''')
print("Prepared debug-only fixture with candidate frontend; all live requests blocked")

package com.fovyn.health

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.ConsoleMessage
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject

/** Unified app shell. Same HTTPS application and API origin as browser Fovyn;
 * no bundled copy, local proxy, service credential or second login. */
class UnifiedActivity : ComponentActivity() {
    private lateinit var web: WebView
    private lateinit var progress: ProgressBar
    private lateinit var errorPanel: LinearLayout
    private lateinit var errorText: TextView
    private lateinit var retry: Button
    private var authBridge: NativeAuthBridge? = null
    private var pendingCamera: PermissionRequest? = null
    private var pendingFile: ValueCallback<Array<Uri>>? = null
    private var pendingBarcode: JavaScriptReplyProxy? = null
    private var authReady = false
    private var webUsable = true
    private val startupHandler = Handler(Looper.getMainLooper())
    private var startupEpoch = 0L
    private var startupPending = false
    private var startupDeadline = 0L
    private var lastLaunchState = "not-ready"
    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val request = pendingCamera
        pendingCamera = null
        if (request != null) {
            if (granted && UnifiedOriginPolicy.isTrusted(request.origin.toString()) && UnifiedOriginPolicy.isTrusted(web.url))
                request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            else request.deny()
        }
    }
    private val fileChooser = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = pendingFile
        pendingFile = null
        val selected = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            ?.filter { it.scheme == "content" }?.toTypedArray()?.takeIf { it.isNotEmpty() }
        callback?.onReceiveValue(if (UnifiedOriginPolicy.isTrusted(web.url)) selected else null)
    }
    private val barcodeScanner = registerForActivityResult(ScanContract()) { result ->
        val proxy = pendingBarcode
        pendingBarcode = null
        if (proxy != null && UnifiedOriginPolicy.isTrusted(web.url)) {
            val contents = result.contents
            val format = result.formatName
            val valid = contents != null && contents.matches(Regex("[0-9]{8,13}")) && format in setOf("EAN_13", "EAN_8", "UPC_A", "UPC_E")
            sendBarcodeReply(proxy, if (valid) JSONObject().put("status", "found").put("rawValue", contents).put("format", format?.lowercase()) else JSONObject().put("status", "cancelled"))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#F7F6F1"))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        // The authenticated web Account screen is the single Health Connect
        // entry point. No separate utility button is shown over login/startup.
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        root.addView(progress, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(3)))
        val container = FrameLayout(this)
        web = WebView(this)
        container.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        errorPanel = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(24), dp(20), dp(24), dp(20)); setBackgroundColor(Color.parseColor("#F7F6F1")); visibility = View.GONE }
        val errorTitle=TextView(this).apply{text="Fovyn couldn’t start";textSize=24f;gravity=Gravity.CENTER;typeface=Typeface.create("serif",Typeface.NORMAL);setTextColor(Color.parseColor("#173F34"));setPadding(0,0,0,dp(12))}
        errorText = TextView(this).apply { gravity = Gravity.CENTER; textSize = 16f; setTextColor(Color.parseColor("#233F32")) }
        retry = Button(this).apply { text = "Retry Fovyn";isAllCaps=false;setTextColor(Color.WHITE);background=rounded("#173F34","#173F34",14);setOnClickListener { if (authReady) loadHome() else recreate() } }
        errorPanel.addView(errorTitle)
        errorPanel.addView(errorText)
        errorPanel.addView(retry,LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,dp(48)).apply{topMargin=dp(20)})
        container.addView(errorPanel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        root.addView(container, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
        configureWebView()
        val provider=WebViewCompat.getCurrentWebViewPackage(this)
        Log.i("FovynStartup","Android API ${android.os.Build.VERSION.SDK_INT}; WebView ${provider?.packageName?:"unknown"} ${provider?.versionName?:"unknown"}; app ${BuildConfig.VERSION_NAME}")
        authBridge = runCatching { NativeAuthBridge.install(web, applicationContext) }.onFailure{Log.w("FovynStartup","Native authentication bridge failed to install: ${it.javaClass.simpleName}")}.getOrNull()
        authReady = authBridge != null
        if (authReady) {
            installBarcodeBridge()
            loadHome()
        } else showError("Secure sign-in requires an up-to-date Android System WebView. Update it, then retry. The browser version and existing companion remain available.")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webUsable&&web.canGoBack() && UnifiedOriginPolicy.isTrusted(web.copyBackForwardList().let { if (it.currentIndex > 0) it.getItemAtIndex(it.currentIndex - 1).url else null })) web.goBack()
                // Fovyn is a single-page application; its own Back/Close buttons
                // manage workouts and sheets. At the root preserve unsaved UI
                // state by moving the task to background rather than destroying it.
                else moveTaskToBack(true)
            }
        })
    }

    private fun configureWebView() {
        WebView.setWebContentsDebuggingEnabled(false)
        web.settings.apply {
            javaScriptEnabled = true
            userAgentString = "$userAgentString FovynUnified/${BuildConfig.VERSION_NAME}"
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = true
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                if (!request.isForMainFrame) return !UnifiedOriginPolicy.isExternalHttps(url)
                if (UnifiedOriginPolicy.isTrusted(url)) return false
                val healthAction = UnifiedOriginPolicy.healthAction(url)
                if (healthAction != null && UnifiedOriginPolicy.isTrusted(view.url) && errorPanel.visibility!=View.VISIBLE) {
                    // This check is only UI readiness, not authentication or a
                    // trust boundary. Native health uploads remain hard off.
                    view.evaluateJavascript("Boolean(document.querySelector('.app[data-fovyn-launch-state=ready]'))") {ready->
                        if(ready=="true"&&UnifiedOriginPolicy.isTrusted(web.url)&&!isFinishing)openHealthPanel(healthAction)
                    }
                }
                else if (request.hasGesture() && UnifiedOriginPolicy.isTrusted(view.url) && UnifiedOriginPolicy.isExternalHttps(url)) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                }
                return true
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                // NativeAuthBridge binds to the new document's unique reply
                // proxy, not this callback, which can race its first message.
                pendingCamera?.deny(); pendingCamera = null
                pendingBarcode = null
                pendingFile?.onReceiveValue(null); pendingFile = null
                if (!UnifiedOriginPolicy.isTrusted(url)) {
                    view.stopLoading()
                    showError("This address is not the trusted Fovyn site. Open Fovyn again to continue.")
                } else {
                    if(!startupPending&&errorPanel.visibility!=View.VISIBLE)beginStartup()
                    if(startupPending){errorPanel.visibility = View.GONE; progress.visibility = View.VISIBLE}
                }
            }
            override fun onPageFinished(view:WebView,url:String?){
                super.onPageFinished(view,url)
                if(startupPending&&UnifiedOriginPolicy.isTrusted(url)){Log.i("FovynStartup","Trusted page loaded; waiting for auth/UI readiness");checkStartup(startupEpoch)}
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                Log.w("FovynStartup","WebView load error: ${error.errorCode}; main-frame=${request.isForMainFrame}; target=${diagnosticTarget(request.url)}")
                if (request.isForMainFrame) showError("Fovyn could not load. Check your connection and retry.")
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                Log.w("FovynStartup","WebView HTTP ${response.statusCode}; main-frame=${request.isForMainFrame}; target=${diagnosticTarget(request.url)}")
                if (request.isForMainFrame) showError("Fovyn is temporarily unavailable (${response.statusCode}). Retry when connected.")
            }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel()
                Log.w("FovynStartup","Secure connection failure: ${error.primaryError}; target=${diagnosticTarget(Uri.parse(error.url))}")
                if (error.url == view.url) showError("Fovyn could not establish a secure connection. Check your network and retry.")
            }
            override fun onRenderProcessGone(view:WebView,detail:RenderProcessGoneDetail):Boolean{
                Log.w("FovynStartup","WebView renderer stopped; crashed=${detail.didCrash()}")
                runCatching{authBridge?.close()};authBridge=null;authReady=false;webUsable=false
                (view.parent as? android.view.ViewGroup)?.removeView(view);view.destroy()
                showError("Android WebView stopped. Retry Fovyn to open a new secure session.")
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message:ConsoleMessage):Boolean {
                // Never forward general browser messages: an auth SDK may log
                // personal data or tokens. Only fixed first-party markers and
                // error metadata with no source URLs or message payloads.
                val diagnostic=authDiagnosticCode(message.message().orEmpty())
                if(diagnostic!=null)Log.i("FovynAuthDiagnostic",diagnostic)
                else if(message.messageLevel()==ConsoleMessage.MessageLevel.ERROR||message.messageLevel()==ConsoleMessage.MessageLevel.WARNING)
                    Log.w("FovynStartup","WebView console ${message.messageLevel().name}; line=${message.lineNumber()}; target=${diagnosticTarget(message.sourceId()?.let(Uri::parse))}")
                return true
            }
            override fun onProgressChanged(view: WebView, value: Int) {
                progress.progress = value
                progress.visibility = if (value >= 100 || errorPanel.visibility == View.VISIBLE) View.GONE else View.VISIBLE
            }
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val onlyVideo = request.resources.toSet() == setOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                    if (!onlyVideo || !UnifiedOriginPolicy.isTrusted(request.origin.toString()) || !UnifiedOriginPolicy.isTrusted(web.url)) { request.deny(); return@runOnUiThread }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    else if (pendingCamera == null) { pendingCamera = request; cameraPermission.launch(Manifest.permission.CAMERA) }
                    else request.deny()
                }
            }
            override fun onPermissionRequestCanceled(request: PermissionRequest) { if (pendingCamera == request) pendingCamera = null }
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                if (!UnifiedOriginPolicy.isTrusted(view.url)) { callback.onReceiveValue(null); return true }
                pendingFile?.onReceiveValue(null)
                pendingFile = callback
                try { fileChooser.launch(params.createIntent()) }
                catch (_: Exception) { callback.onReceiveValue(null); pendingFile = null }
                return true
            }
        }
    }

    private fun installBarcodeBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        WebViewCompat.addWebMessageListener(web, "FovynNativeBarcode", setOf(UnifiedOriginPolicy.ORIGIN)) { _, message, source, isMainFrame, proxy ->
            if (!isMainFrame || !UnifiedOriginPolicy.isTrusted(source.toString()) || !UnifiedOriginPolicy.isTrusted(web.url) || message.data != "scan") return@addWebMessageListener
            if (pendingBarcode != null) { sendBarcodeReply(proxy, JSONObject().put("status", "busy")); return@addWebMessageListener }
            pendingBarcode = proxy
            try {
                barcodeScanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.EAN_13, ScanOptions.EAN_8, ScanOptions.UPC_A, ScanOptions.UPC_E).setPrompt("Scan an EAN or UPC food barcode").setBeepEnabled(false).setOrientationLocked(false))
            } catch (_: Exception) { pendingBarcode = null; sendBarcodeReply(proxy, JSONObject().put("status", "unavailable")) }
        }
    }
    private fun sendBarcodeReply(proxy: JavaScriptReplyProxy, message: JSONObject) { runCatching { proxy.postMessage(message.toString()) } }
    private fun openHealthPanel(action: String? = null) {
        val intent = Intent(this, MainActivity::class.java)
        if (action != null) intent.data = Uri.parse("fovyn-health://$action")
        startActivity(intent)
    }
    private fun loadHome() { authBridge?.resetPage();beginStartup();web.loadUrl(UnifiedOriginPolicy.ORIGIN + "/") }
    private fun beginStartup(){
        startupHandler.removeCallbacksAndMessages(null);startupEpoch++;startupPending=true;lastLaunchState="not-ready"
        startupDeadline=SystemClock.elapsedRealtime()+25_000L
        errorPanel.visibility=View.GONE;progress.visibility=View.VISIBLE
        val epoch=startupEpoch
        Log.i("FovynStartup","Waiting for trusted Fovyn interface")
        startupHandler.postDelayed({expireStartup(epoch)},25_000L)
        startupHandler.postDelayed({checkStartup(epoch)},1000L)
    }
    private fun checkStartup(epoch:Long){
        if(!startupPending||epoch!=startupEpoch)return
        if(SystemClock.elapsedRealtime()>=startupDeadline){expireStartup(epoch);return}
        if(UnifiedOriginPolicy.isTrusted(web.url)){
            // Read a fixed status marker only: never read DOM content, tokens
            // or user data. Recognize the currently deployed legacy form too.
            web.evaluateJavascript("(function(){var el=document.querySelector('[data-fovyn-launch-state]');if(el)return el.getAttribute('data-fovyn-launch-state');return document.querySelector('.auth-home,.app,.auth-verification')?'ready':'not-ready';})()") { state ->
                if(!startupPending||epoch!=startupEpoch)return@evaluateJavascript
                lastLaunchState=when(state){"\"ready\""->"ready";"\"error\""->"error";"\"loading\""->"loading";else->"not-ready"}
                if(lastLaunchState=="ready"||lastLaunchState=="error"){
                    Log.i("FovynStartup","Web interface state: $lastLaunchState")
                    finishStartup();return@evaluateJavascript
                }
                startupHandler.postDelayed({checkStartup(epoch)},1000L)
            }
        }else startupHandler.postDelayed({checkStartup(epoch)},1000L)
    }
    private fun expireStartup(epoch:Long){
        if(!startupPending||epoch!=startupEpoch)return
        Log.w("FovynStartup","Startup timed out before usable interface; state=$lastLaunchState")
        showError("Fovyn did not finish starting. This may be a secure session, network or Android WebView problem. Retry Fovyn. Your saved data has not changed.")
    }
    private fun finishStartup(){ startupPending=false;startupHandler.removeCallbacksAndMessages(null);progress.visibility=View.GONE }
    private fun showError(message: String) { finishStartup();errorText.text = message;errorPanel.visibility = View.VISIBLE }
    private fun diagnosticTarget(uri:Uri?):String=when {
        UnifiedOriginPolicy.isTrusted(uri?.toString())->"fovyn"
        uri?.host==Uri.parse(BuildConfig.SUPABASE_URL).host->"auth-service"
        else->"other"
    }
    private fun rounded(fill:String,stroke:String,radius:Int)=GradientDrawable().apply{setColor(Color.parseColor(fill));setStroke(dp(1),Color.parseColor(stroke));cornerRadius=dp(radius).toFloat()}
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    override fun onResume() { super.onResume(); if (::web.isInitialized&&webUsable) web.onResume();if(startupPending&&SystemClock.elapsedRealtime()>=startupDeadline)expireStartup(startupEpoch) }
    override fun onPause() { if (::web.isInitialized&&webUsable) web.onPause(); super.onPause() }
    override fun onDestroy() {
        finishStartup()
        pendingCamera?.deny(); pendingCamera = null
        pendingFile?.onReceiveValue(null); pendingFile = null
        pendingBarcode = null
        authBridge?.close(); authBridge = null
        if (::web.isInitialized&&webUsable) { if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) WebViewCompat.removeWebMessageListener(web, "FovynNativeBarcode"); web.stopLoading(); web.destroy() }
        super.onDestroy()
    }
}

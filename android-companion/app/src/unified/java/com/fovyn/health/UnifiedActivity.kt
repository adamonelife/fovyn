package com.fovyn.health

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.PermissionRequest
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
        val toolbar = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; orientation = LinearLayout.HORIZONTAL; setPadding(dp(12), 0, dp(8), 0) }
        val name = TextView(this).apply { text = "Fovyn"; textSize = 18f; setTextColor(Color.parseColor("#233F32")) }
        toolbar.addView(name, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        toolbar.addView(Button(this).apply { text = "Health Connect"; setOnClickListener { openHealthPanel() } }, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, dp(48)))
        root.addView(toolbar)
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply { max = 100 }
        root.addView(progress, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(3)))
        val container = FrameLayout(this)
        web = WebView(this)
        container.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        errorPanel = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(24), dp(20), dp(24), dp(20)); setBackgroundColor(Color.parseColor("#F7F6F1")); visibility = View.GONE }
        errorText = TextView(this).apply { gravity = Gravity.CENTER; textSize = 16f; setTextColor(Color.parseColor("#233F32")) }
        retry = Button(this).apply { text = "Retry"; setOnClickListener { if (authReady) loadHome() else recreate() } }
        errorPanel.addView(errorText)
        errorPanel.addView(retry)
        container.addView(errorPanel, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        root.addView(container, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
        configureWebView()
        authBridge = runCatching { NativeAuthBridge.install(web, applicationContext) }.getOrNull()
        authReady = authBridge != null
        if (authReady) {
            installBarcodeBridge()
            loadHome()
        } else showError("Secure sign-in requires an up-to-date Android System WebView. Update it, then retry. The browser version and existing companion remain available.")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack() && UnifiedOriginPolicy.isTrusted(web.copyBackForwardList().let { if (it.currentIndex > 0) it.getItemAtIndex(it.currentIndex - 1).url else null })) web.goBack()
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
            userAgentString = "$userAgentString FovynUnified/2.2"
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
                if (healthAction != null && UnifiedOriginPolicy.isTrusted(view.url)) openHealthPanel(healthAction)
                else if (request.hasGesture() && UnifiedOriginPolicy.isTrusted(view.url) && UnifiedOriginPolicy.isExternalHttps(url)) {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                }
                return true
            }
            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                authBridge?.resetPage()
                pendingCamera?.deny(); pendingCamera = null
                pendingBarcode = null
                pendingFile?.onReceiveValue(null); pendingFile = null
                if (!UnifiedOriginPolicy.isTrusted(url)) {
                    view.stopLoading()
                    showError("This address is not the trusted Fovyn site. Open Fovyn again to continue.")
                } else { errorPanel.visibility = View.GONE; progress.visibility = View.VISIBLE }
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showError("Fovyn could not load. Check your connection and retry.")
            }
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame) showError("Fovyn is temporarily unavailable (${response.statusCode}). Retry when connected.")
            }
            override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
                handler.cancel()
                if (error.url == view.url) showError("Fovyn could not establish a secure connection. Check your network and retry.")
            }
        }
        web.webChromeClient = object : WebChromeClient() {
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
    private fun loadHome() { errorPanel.visibility = View.GONE; progress.visibility = View.VISIBLE; web.loadUrl(UnifiedOriginPolicy.ORIGIN + "/") }
    private fun showError(message: String) { errorText.text = message; progress.visibility = View.GONE; errorPanel.visibility = View.VISIBLE }
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()
    override fun onResume() { super.onResume(); if (::web.isInitialized) web.onResume() }
    override fun onPause() { if (::web.isInitialized) web.onPause(); super.onPause() }
    override fun onDestroy() {
        pendingCamera?.deny(); pendingCamera = null
        pendingFile?.onReceiveValue(null); pendingFile = null
        pendingBarcode = null
        authBridge?.close(); authBridge = null
        if (::web.isInitialized) { if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) WebViewCompat.removeWebMessageListener(web, "FovynNativeBarcode"); web.stopLoading(); web.destroy() }
        super.onDestroy()
    }
}

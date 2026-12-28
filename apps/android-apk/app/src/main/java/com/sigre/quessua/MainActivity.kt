package com.sigre.quessua

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var splashOverlay: View
    private lateinit var errorContainer: View
    private lateinit var retryButton: Button
    private lateinit var assetLoader: WebViewAssetLoader

    private val handler = Handler(Looper.getMainLooper())
    private var splashHidden = false
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val localAppHost = "appassets.androidplatform.net"

    private val allowedWebViewHosts = setOf(
        localAppHost,
        "sigredmedoquessua.com",
        "www.sigredmedoquessua.com",
        "accounts.google.com",
        "apis.google.com",
        "oauth2.googleapis.com",
        "googleapis.com",
        "googleusercontent.com",
        "gstatic.com",
        "ssl.gstatic.com",
        "supabase.co",
        "firebaseapp.com",
        "firebaseio.com",
        "run.app"
    )

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback ?: return@registerForActivityResult
            var results: Array<Uri>? = null

            if (result.resultCode == RESULT_OK) {
                val data = result.data
                val clipData = data?.clipData
                if (clipData != null) {
                    results = Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                } else if (data?.data != null) {
                    results = arrayOf(data.data!!)
                }
            }

            callback.onReceiveValue(results)
            filePathCallback = null
        }

    private val hideSplashRunnable = Runnable { hideSplashOverlay() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, true)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }

        setContentView(R.layout.activity_main)

        val rootView = findViewById<View>(R.id.rootContainer)
        ViewCompat.setOnApplyWindowInsetsListener(rootView) { view, insets ->
            val systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(systemBars.left, systemBars.top, systemBars.right, maxOf(systemBars.bottom, ime.bottom))
            insets
        }

        webView = findViewById(R.id.sigreWebView)
        splashOverlay = findViewById(R.id.splashOverlay)
        errorContainer = findViewById(R.id.offlineContainer)
        retryButton = findViewById(R.id.retryButton)

        assetLoader = WebViewAssetLoader.Builder()
            .setDomain(localAppHost)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        retryButton.setOnClickListener {
            loadLocalBundle()
        }

        configureWebView()
        setupBackNavigation()

        // Failsafe para nunca prender o utilizador no ecrã de arranque
        handler.postDelayed(hideSplashRunnable, 2200L)

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
            hideSplashOverlay()
        } else {
            loadLocalBundle()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false

            // Segurança reforçada para app autónomo
            allowFileAccess = false
            allowContentAccess = true
            @Suppress("DEPRECATION")
            allowFileAccessFromFileURLs = false
            @Suppress("DEPRECATION")
            allowUniversalAccessFromFileURLs = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "$userAgentString SIGREAndroidAPK/${BuildConfig.VERSION_NAME} SigreTech"
        }

        webView.overScrollMode = View.OVER_SCROLL_NEVER
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false

        val nativeBridge = SigreAndroidBridge(this)
        webView.addJavascriptInterface(nativeBridge, "AndroidInterface")
        webView.addJavascriptInterface(nativeBridge, "SigreNative")

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            enqueueSafeDownload(url, userAgent, contentDisposition, mimeType)
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                openSystemFilePicker(fileChooserParams)
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val uri = request?.url ?: return null
                if (uri.host?.equals(localAppHost, ignoreCase = true) == true) {
                    val path = uri.path ?: "/"

                    // Nunca devolver HTML em chamadas /api/* locais no app autónomo
                    if (path == "/api" || path.startsWith("/api/") || path.startsWith("/socket.io")) {
                        val jsonBytes = """{"success":false,"staticCdnMode":true,"error":"standalone_local_api_disabled"}"""
                            .toByteArray(StandardCharsets.UTF_8)
                        return WebResourceResponse(
                            "application/json",
                            "UTF-8",
                            404,
                            "Not Found",
                            mapOf("Cache-Control" to "no-store"),
                            ByteArrayInputStream(jsonBytes)
                        )
                    }

                    val normalized = when {
                        path.isEmpty() || path == "/" -> "/www/index.html"
                        path.startsWith("/www/") -> path
                        else -> "/www$path"
                    }
                    val mappedUri = uri.buildUpon().path(normalized).build()
                    val direct = assetLoader.shouldInterceptRequest(mappedUri)
                    if (direct != null) {
                        return withExplicitMimeType(normalized, direct)
                    }

                    // SPA fallback: rotas internas sem extensão retornam index.html embutido
                    val lastSegment = normalized.substringAfterLast('/')
                    if (!lastSegment.contains('.')) {
                        val fallbackUri = uri.buildUpon().path("/www/index.html").build()
                        val fallbackRes = assetLoader.shouldInterceptRequest(fallbackUri)
                        if (fallbackRes != null) {
                            return withExplicitMimeType("/www/index.html", fallbackRes)
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request)
            }

            private fun withExplicitMimeType(assetPath: String, res: WebResourceResponse): WebResourceResponse {
                val lower = assetPath.lowercase(Locale.ROOT)
                val explicitMime = when {
                    lower.endsWith(".html") || lower.endsWith(".htm") -> "text/html"
                    lower.endsWith(".js") || lower.endsWith(".mjs") -> "text/javascript"
                    lower.endsWith(".css") -> "text/css"
                    lower.endsWith(".json") -> "application/json"
                    lower.endsWith(".svg") -> "image/svg+xml"
                    lower.endsWith(".png") -> "image/png"
                    lower.endsWith(".jpg") || lower.endsWith(".jpeg") -> "image/jpeg"
                    lower.endsWith(".webp") -> "image/webp"
                    lower.endsWith(".ico") -> "image/x-icon"
                    lower.endsWith(".woff2") -> "font/woff2"
                    lower.endsWith(".woff") -> "font/woff"
                    lower.endsWith(".ttf") -> "font/ttf"
                    else -> res.mimeType
                }
                if (explicitMime != null && explicitMime != res.mimeType) {
                    res.mimeType = explicitMime
                }
                if (res.encoding.isNullOrBlank() && (explicitMime?.startsWith("text/") == true || explicitMime == "application/json" || explicitMime == "image/svg+xml")) {
                    res.encoding = "UTF-8"
                }
                val headers = res.responseHeaders?.toMutableMap() ?: mutableMapOf()
                if (!headers.containsKey("Access-Control-Allow-Origin")) {
                    headers["Access-Control-Allow-Origin"] = "*"
                }
                res.responseHeaders = headers
                return res
            }

            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase(Locale.ROOT) ?: return false

                if (scheme == "tel" || scheme == "mailto" || scheme == "whatsapp" || scheme == "geo") {
                    openExternalIntent(Intent(Intent.ACTION_VIEW, uri))
                    return true
                }

                if (scheme != "https" && scheme != "http") {
                    return true
                }

                val host = uri.host?.lowercase(Locale.ROOT) ?: ""
                val isAllowed = allowedWebViewHosts.any { allowed ->
                    host == allowed || host.endsWith(".$allowed")
                }

                if (!isAllowed) {
                    openExternalIntent(Intent(Intent.ACTION_VIEW, uri))
                    return true
                }

                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript(
                    "window.__SIGRE_NATIVE__='android';window.__SIGRE_STANDALONE_PLATFORM__='apk';",
                    null
                )
                CookieManager.getInstance().flush()
                errorContainer.visibility = View.GONE
                webView.visibility = View.VISIBLE
                hideSplashOverlay()
            }
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun hasBundledApp(): Boolean {
        return try {
            assets.open("www/index.html").use { true }
        } catch (_: IOException) {
            false
        }
    }

    private fun loadLocalBundle() {
        if (!hasBundledApp()) {
            webView.visibility = View.INVISIBLE
            errorContainer.visibility = View.VISIBLE
            hideSplashOverlay()
            return
        }
        errorContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webView.loadUrl(BuildConfig.SIGRE_LOCAL_ENTRY_URL)
    }

    private fun hideSplashOverlay() {
        if (splashHidden) return
        splashHidden = true
        handler.removeCallbacks(hideSplashRunnable)
        splashOverlay.animate()
            .alpha(0f)
            .setDuration(180L)
            .withEndAction { splashOverlay.visibility = View.GONE }
            .start()
    }

    private fun openSystemFilePicker(fileChooserParams: WebChromeClient.FileChooserParams?) {
        val intent = try {
            fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
        } catch (_: Exception) {
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
        }

        val chooser = Intent.createChooser(intent, getString(R.string.chooser_title))
        try {
            fileChooserLauncher.launch(chooser)
        } catch (_: ActivityNotFoundException) {
            filePathCallback?.onReceiveValue(null)
            filePathCallback = null
            Toast.makeText(this, getString(R.string.file_picker_error), Toast.LENGTH_SHORT).show()
        }
    }

    private fun sanitizeFileName(rawName: String, fallbackExt: String = "pdf"): String {
        val cleaned = rawName
            .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            .trim('_')
            .take(120)
        if (cleaned.isNotEmpty()) return cleaned
        return "SIGRE-Quessua-${System.currentTimeMillis()}.$fallbackExt"
    }

    internal fun saveBase64BytesToDownloads(rawBase64: String, rawFileName: String, rawMimeType: String) {
        val cleanMime = rawMimeType.trim().ifEmpty { "application/octet-stream" }
        val defaultExt = when {
            cleanMime.contains("pdf") -> "pdf"
            cleanMime.contains("sheet") || cleanMime.contains("excel") -> "xlsx"
            cleanMime.contains("csv") -> "csv"
            cleanMime.contains("png") -> "png"
            else -> "bin"
        }
        val safeName = sanitizeFileName(rawFileName, defaultExt)

        val payloadB64 = rawBase64.substringAfter("base64,", rawBase64).trim()
        if (payloadB64.isEmpty()) return

        try {
            val bytes = Base64.decode(payloadB64, Base64.DEFAULT)
            if (bytes.isEmpty()) return

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                    put(MediaStore.Downloads.MIME_TYPE, cleanMime)
                    put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/SIGRE Quessua")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = contentResolver
                val itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IOException("MediaStore insert failed")
                resolver.openOutputStream(itemUri)?.use { out ->
                    out.write(bytes)
                } ?: throw IOException("OutputStream unavailable")
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(itemUri, values, null, null)
            } else {
                @Suppress("DEPRECATION")
                val downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val targetDir = File(downloadsDir, "SIGRE Quessua")
                if (!targetDir.exists()) targetDir.mkdirs()
                val outFile = File(targetDir, safeName)
                FileOutputStream(outFile).use { out ->
                    out.write(bytes)
                }
            }

            runOnUiThread {
                Toast.makeText(this, getString(R.string.download_started, safeName), Toast.LENGTH_LONG).show()
            }
        } catch (_: Exception) {
            runOnUiThread {
                Toast.makeText(this, getString(R.string.download_unsupported), Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun enqueueSafeDownload(
        url: String,
        userAgent: String,
        contentDisposition: String,
        mimeType: String
    ) {
        if (url.startsWith("data:")) {
            val comma = url.indexOf(',')
            val meta = if (comma > 5) url.substring(5, comma) else ""
            val resolvedMime = meta.substringBefore(';').ifBlank { mimeType }
            val guessed = URLUtil.guessFileName("export", contentDisposition, resolvedMime)
            if (comma > 0) {
                saveBase64BytesToDownloads(url.substring(comma + 1), guessed, resolvedMime)
                return
            }
        }

        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            Toast.makeText(this, getString(R.string.download_unsupported), Toast.LENGTH_SHORT).show()
            return
        }

        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setMimeType(mimeType)
                addRequestHeader("User-Agent", userAgent)
                setTitle(fileName)
                setDescription(getString(R.string.download_description))
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
            }
            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            dm.enqueue(request)
            Toast.makeText(this, getString(R.string.download_started, fileName), Toast.LENGTH_SHORT).show()
        } catch (_: Exception) {
            openExternalIntent(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        }
    }

    private fun openExternalIntent(intent: Intent) {
        try {
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, getString(R.string.external_app_error), Toast.LENGTH_SHORT).show()
        }
    }

    override fun onDestroy() {
        handler.removeCallbacks(hideSplashRunnable)
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        try {
            webView.stopLoading()
            webView.removeJavascriptInterface("AndroidInterface")
            webView.removeJavascriptInterface("SigreNative")
            webView.webChromeClient = null
            webView.destroy()
        } catch (_: Exception) {
        }
        super.onDestroy()
    }

    class SigreAndroidBridge(private val activity: MainActivity) {
        @JavascriptInterface
        fun getPlatform(): String = "apk"

        @JavascriptInterface
        fun getPublisher(): String = BuildConfig.SIGRE_PUBLISHER

        @JavascriptInterface
        fun getAppVersion(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun isNativeShell(): Boolean = true

        @JavascriptInterface
        fun isStandalone(): Boolean = true

        @JavascriptInterface
        fun saveBase64File(base64Data: String, fileName: String, mimeType: String) {
            Thread {
                activity.saveBase64BytesToDownloads(base64Data, fileName, mimeType)
            }.start()
        }

        @JavascriptInterface
        fun showToast(message: String) {
            val safeMsg = message.take(180).trim()
            if (safeMsg.isEmpty()) return
            activity.runOnUiThread {
                Toast.makeText(activity, safeMsg, Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            val clean = url.trim()
            val allowed = clean.startsWith("https://") ||
                clean.startsWith("http://") ||
                clean.startsWith("mailto:") ||
                clean.startsWith("tel:")
            if (!allowed) return
            activity.runOnUiThread {
                activity.openExternalIntent(Intent(Intent.ACTION_VIEW, Uri.parse(clean)))
            }
        }

        @JavascriptInterface
        fun reloadApp() {
            activity.runOnUiThread {
                activity.loadLocalBundle()
            }
        }
    }
}


package com.sigre.quessua

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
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
import java.io.IOException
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
        "ssl.gstatic.com"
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

            // Segurança reforçada contra alertas do Google Play Protect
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

        webView.addJavascriptInterface(SigreAndroidBridge(this), "AndroidInterface")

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
                    val normalized = when {
                        path.isEmpty() || path == "/" -> "/www/index.html"
                        path.startsWith("/www/") -> path
                        else -> "/www$path"
                    }
                    val mappedUri = uri.buildUpon().path(normalized).build()
                    val direct = assetLoader.shouldInterceptRequest(mappedUri)
                    if (direct != null) {
                        return direct
                    }

                    // SPA fallback: rotas internas sem extensão retornam index.html embutido
                    val lastSegment = normalized.substringAfterLast('/')
                    if (!lastSegment.contains('.')) {
                        val fallbackUri = uri.buildUpon().path("/www/index.html").build()
                        return assetLoader.shouldInterceptRequest(fallbackUri)
                    }
                }
                return super.shouldInterceptRequest(view, request)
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
        // Usa o seletor nativo do Android (zero permissões perigosas exigidas)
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

    private fun enqueueSafeDownload(
        url: String,
        userAgent: String,
        contentDisposition: String,
        mimeType: String
    ) {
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
        webView.destroy()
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

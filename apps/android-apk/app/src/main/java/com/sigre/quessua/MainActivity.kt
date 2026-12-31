package com.sigre.quessua

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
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
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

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
    private val livePortalOrigin = "https://sigredmedoquessua.com"
    private val livePortalEntryUrl = "$livePortalOrigin/?platform=apk"
    private val versionCheckUrl = "$livePortalOrigin/version.json"
    private val biometricPrefsName = "sigre_biometric_prefs"
    private val probeExecutor = Executors.newSingleThreadExecutor()
    private var connectivityCallback: ConnectivityManager.NetworkCallback? = null

    private val nativeInjectJs =
        "(function(){try{" +
            "window.__SIGRE_NATIVE__='android';" +
            "window.__SIGRE_STANDALONE_PLATFORM__='apk';" +
            "if(document.documentElement){document.documentElement.classList.add('sigre-native-app');}" +
            "if(!document.getElementById('sigre-native-hide-preview')){" +
            "var st=document.createElement('style');" +
            "st.id='sigre-native-hide-preview';" +
            "st.textContent='#preview-env-switcher,#preview-env-switcher-expand,#navbar-admin-aplicativos-btn,#rail-admin-aplicativos,#m-admin-aplicativos{display:none!important;}';" +
            "(document.head||document.documentElement).appendChild(st);" +
            "}" +
            "}catch(e){}})();"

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

    private val permissionsPrefsName = "sigre_permissions_prefs"
    private val permissionsPromptVersionKey = "permissions_prompt_version"
    private val currentPermissionsPromptVersion = 1
    private val notificationChannelId = "sigre_official_alerts"
    private var pendingNotifRoute: String? = null
    private var pendingNotifId: String? = null

    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingGeolocationCallback: GeolocationPermissions.Callback? = null
    private var pendingGeolocationOrigin: String? = null
    private var permissionRequestInFlight = false

    private val runtimePermissionsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            permissionRequestInFlight = false
            flushPendingWebPermissionRequest()
            flushPendingGeolocationRequest()
            notifyWebPermissionsUpdated()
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
            probeLivePortalAndLoad()
        }

        configureWebView()
        createNotificationChannel()
        captureNotificationIntent(intent)
        setupBackNavigation()
        registerNetworkReconnectObserver()

        // Failsafe para nunca prender o utilizador no ecrã de arranque
        handler.postDelayed(hideSplashRunnable, 2600L)

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
            hideSplashOverlay()
        } else {
            probeLivePortalAndLoad()
        }

        // Ao abrir pela primeira vez (ou após atualização para esta versão com permissões),
        // dispara os diálogos nativos do sistema Android com um breve atraso para suavidade visual.
        handler.postDelayed({ maybeRequestStartupPermissions() }, 900L)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureNotificationIntent(intent)
        flushPendingNotificationRoute()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            notifyWebPermissionsUpdated()
            flushPendingNotificationRoute()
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
            setGeolocationEnabled(true)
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

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                runOnUiThread {
                    val missing = mutableListOf<String>()
                    val resources = request.resources ?: emptyArray()
                    if (resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
                        !hasPermission(Manifest.permission.CAMERA)
                    ) {
                        missing.add(Manifest.permission.CAMERA)
                    }
                    if (resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                        !hasPermission(Manifest.permission.RECORD_AUDIO)
                    ) {
                        missing.add(Manifest.permission.RECORD_AUDIO)
                    }

                    if (missing.isEmpty()) {
                        request.grant(resources)
                    } else {
                        pendingWebPermissionRequest?.deny()
                        pendingWebPermissionRequest = request
                        launchNativePermissionPrompt(missing)
                    }
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (origin == null || callback == null) return
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false)
                } else {
                    pendingGeolocationCallback?.invoke(pendingGeolocationOrigin ?: origin, false, false)
                    pendingGeolocationOrigin = origin
                    pendingGeolocationCallback = callback
                    launchNativePermissionPrompt(
                        listOf(
                            Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION
                        )
                    )
                }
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

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                view?.evaluateJavascript(nativeInjectJs, null)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript(nativeInjectJs, null)
                CookieManager.getInstance().flush()
                errorContainer.visibility = View.GONE
                webView.visibility = View.VISIBLE
                hideSplashOverlay()
                notifyWebPermissionsUpdated()
                flushPendingNotificationRoute()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    val host = request.url?.host?.lowercase(Locale.ROOT) ?: ""
                    if (host == "sigredmedoquessua.com" || host == "www.sigredmedoquessua.com") {
                        loadLocalBundle()
                    }
                }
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

    private fun isLivePortalReachable(): Boolean {
        var conn: HttpURLConnection? = null
        return try {
            val url = URL("$versionCheckUrl?t=${System.currentTimeMillis()}")
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 3500
                readTimeout = 3500
                useCaches = false
            }
            val code = conn.responseCode
            val ct = (conn.contentType ?: "").lowercase(Locale.ROOT)
            code == HttpURLConnection.HTTP_OK && (ct.contains("json") || ct.contains("text"))
        } catch (_: Exception) {
            false
        } finally {
            try {
                conn?.disconnect()
            } catch (_: Exception) {
            }
        }
    }

    internal fun probeLivePortalAndLoad() {
        probeExecutor.execute {
            val online = isLivePortalReachable()
            runOnUiThread {
                if (isFinishing || isDestroyed || !::webView.isInitialized) return@runOnUiThread
                if (online) {
                    errorContainer.visibility = View.GONE
                    webView.visibility = View.VISIBLE
                    webView.loadUrl(livePortalEntryUrl)
                } else {
                    loadLocalBundle()
                }
            }
        }
    }

    private fun registerNetworkReconnectObserver() {
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    runOnUiThread {
                        if (!::webView.isInitialized) return@runOnUiThread
                        val currentUrl = webView.url ?: ""
                        val onOfflineUi = errorContainer.visibility == View.VISIBLE || currentUrl.isBlank()
                        if (onOfflineUi) {
                            probeLivePortalAndLoad()
                        } else if (
                            currentUrl.startsWith("https://$localAppHost") ||
                            currentUrl.startsWith(livePortalOrigin) ||
                            currentUrl.startsWith("https://www.sigredmedoquessua.com")
                        ) {
                            webView.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('sigre-network-reconnected'));",
                                null
                            )
                        }
                    }
                }
            }
            connectivityCallback = cb
            cm.registerDefaultNetworkCallback(cb)
        } catch (_: Exception) {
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

    private fun hasPermission(permission: String): Boolean {
        return ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasLocationPermission(): Boolean {
        return hasPermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
    }

    private fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPermission(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
    }

    private fun hasStoragePermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPermission(Manifest.permission.READ_MEDIA_IMAGES)
        } else if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            hasPermission(Manifest.permission.READ_EXTERNAL_STORAGE) &&
                hasPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        } else {
            hasPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    }

    private fun getRequiredRuntimePermissions(): List<String> {
        val list = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            list.add(Manifest.permission.POST_NOTIFICATIONS)
            list.add(Manifest.permission.READ_MEDIA_IMAGES)
        } else {
            list.add(Manifest.permission.READ_EXTERNAL_STORAGE)
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
                list.add(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            }
        }
        list.add(Manifest.permission.CAMERA)
        list.add(Manifest.permission.RECORD_AUDIO)
        list.add(Manifest.permission.ACCESS_FINE_LOCATION)
        list.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        return list
    }

    private fun getMissingRuntimePermissions(): List<String> {
        return getRequiredRuntimePermissions().filter { !hasPermission(it) }
    }

    private fun getPermissionsForKey(key: String): List<String> {
        return when (key.lowercase(Locale.ROOT).trim()) {
            "notifications" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                listOf(Manifest.permission.POST_NOTIFICATIONS)
            } else emptyList()
            "camera" -> listOf(Manifest.permission.CAMERA)
            "microphone" -> listOf(Manifest.permission.RECORD_AUDIO)
            "location" -> listOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
            "storage" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                listOf(Manifest.permission.READ_MEDIA_IMAGES)
            } else if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
                listOf(
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                )
            } else {
                listOf(Manifest.permission.READ_EXTERNAL_STORAGE)
            }
            else -> emptyList()
        }
    }

    private fun launchNativePermissionPrompt(permissions: List<String>) {
        val missing = permissions.distinct().filter { !hasPermission(it) }
        if (missing.isEmpty()) {
            notifyWebPermissionsUpdated()
            return
        }
        if (permissionRequestInFlight) return
        permissionRequestInFlight = true
        try {
            runtimePermissionsLauncher.launch(missing.toTypedArray())
        } catch (_: Exception) {
            permissionRequestInFlight = false
            notifyWebPermissionsUpdated()
        }
    }

    private fun maybeRequestStartupPermissions() {
        val prefs = getSharedPreferences(permissionsPrefsName, Context.MODE_PRIVATE)
        val savedVersion = prefs.getInt(permissionsPromptVersionKey, 0)
        val missing = getMissingRuntimePermissions()
        if (missing.isEmpty()) {
            if (savedVersion < currentPermissionsPromptVersion) {
                prefs.edit().putInt(permissionsPromptVersionKey, currentPermissionsPromptVersion).apply()
            }
            return
        }
        // Primeira abertura ou primeira abertura após atualização com suporte a permissões nativas
        if (savedVersion < currentPermissionsPromptVersion) {
            prefs.edit().putInt(permissionsPromptVersionKey, currentPermissionsPromptVersion).apply()
            launchNativePermissionPrompt(missing)
        }
    }

    private fun flushPendingWebPermissionRequest() {
        val req = pendingWebPermissionRequest ?: return
        pendingWebPermissionRequest = null
        val resources = req.resources ?: emptyArray()
        val allowed = resources.filter { res ->
            when (res) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> hasPermission(Manifest.permission.CAMERA)
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> hasPermission(Manifest.permission.RECORD_AUDIO)
                else -> true
            }
        }
        if (allowed.isNotEmpty()) {
            req.grant(allowed.toTypedArray())
        } else {
            req.deny()
        }
    }

    private fun flushPendingGeolocationRequest() {
        val cb = pendingGeolocationCallback ?: return
        val origin = pendingGeolocationOrigin ?: return
        pendingGeolocationCallback = null
        pendingGeolocationOrigin = null
        cb.invoke(origin, hasLocationPermission(), false)
    }

    internal fun buildPermissionStatusJson(): String {
        val notifGranted = hasNotificationPermission()
        val cameraGranted = hasPermission(Manifest.permission.CAMERA)
        val micGranted = hasPermission(Manifest.permission.RECORD_AUDIO)
        val locGranted = hasLocationPermission()
        val storageGranted = hasStoragePermission()
        val allGranted = notifGranted && cameraGranted && micGranted && locGranted && storageGranted

        val perms = JSONObject().apply {
            put("notifications", if (notifGranted) "granted" else "denied")
            put("camera", if (cameraGranted) "granted" else "denied")
            put("microphone", if (micGranted) "granted" else "denied")
            put("location", if (locGranted) "granted" else "denied")
            put("storage", if (storageGranted) "granted" else "denied")
        }
        return JSONObject().apply {
            put("hasNativePermissionPrompt", true)
            put("canOpenAppSettings", true)
            put("allGranted", allGranted)
            put("androidSdk", Build.VERSION.SDK_INT)
            put("promptVersion", currentPermissionsPromptVersion)
            put("permissions", perms)
        }.toString()
    }

    private fun notifyWebPermissionsUpdated() {
        if (!::webView.isInitialized) return
        val payload = buildPermissionStatusJson()
        runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sigre-permissions-updated',{detail:$payload}));",
                    null
                )
            } catch (_: Exception) {
            }
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val channel = NotificationChannel(
                    notificationChannelId,
                    "SIGRE Quêssua — Avisos",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Alertas oficiais da DME, novos alunos, pedidos de declaração e homologações."
                    enableVibration(true)
                    setShowBadge(true)
                }
                manager.createNotificationChannel(channel)
            } catch (_: Exception) {
            }
        }
    }

    private fun captureNotificationIntent(intent: Intent?) {
        if (intent == null) return
        val route = intent.getStringExtra("sigre_notif_route")
        val notifId = intent.getStringExtra("sigre_notif_id")
        if (!route.isNullOrBlank() || !notifId.isNullOrBlank()) {
            pendingNotifRoute = route?.trim()
            pendingNotifId = notifId?.trim()
            intent.removeExtra("sigre_notif_route")
            intent.removeExtra("sigre_notif_id")
        }
    }

    private fun flushPendingNotificationRoute() {
        if (!::webView.isInitialized) return
        val route = pendingNotifRoute
        val id = pendingNotifId
        if (route.isNullOrBlank() && id.isNullOrBlank()) return
        pendingNotifRoute = null
        pendingNotifId = null
        val detail = JSONObject().apply {
            put("id", id ?: "")
            put("route", route ?: "")
        }.toString()
        runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sigre-notification-click',{detail:$detail}));",
                    null
                )
            } catch (_: Exception) {
            }
        }
    }

    internal fun showNativeNotification(id: String, title: String, body: String, route: String) {
        if (!hasNotificationPermission()) return
        try {
            val safeId = id.ifBlank { "sigre-${System.currentTimeMillis()}" }
            val safeTitle = title.take(120).ifBlank { "SIGRE Quêssua" }
            val safeBody = body.take(300)
            val tapIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("sigre_notif_id", safeId)
                putExtra("sigre_notif_route", route)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
            val pendingIntent = PendingIntent.getActivity(this, safeId.hashCode(), tapIntent, flags)

            val largeIcon = try {
                BitmapFactory.decodeResource(resources, R.mipmap.ic_launcher)
            } catch (_: Exception) {
                null
            }

            val builder = NotificationCompat.Builder(this, notificationChannelId)
                .setSmallIcon(R.drawable.ic_flame)
                .setColor(0xFFE05A4F.toInt())
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(NotificationCompat.BigTextStyle().bigText(safeBody))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)

            if (largeIcon != null) {
                builder.setLargeIcon(largeIcon)
            }

            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.notify(safeId.hashCode(), builder.build())
        } catch (_: Exception) {
        }
    }

    private fun normalizeBiometricEmail(email: String): String {
        return email.trim().lowercase(Locale.ROOT)
    }

    private fun biometricKeyAlias(email: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(normalizeBiometricEmail(email).toByteArray(StandardCharsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }
        return "sigre_bio_${hex.take(24)}"
    }

    private fun hasFingerprintHardware(): Boolean {
        return try {
            packageManager.hasSystemFeature(PackageManager.FEATURE_FINGERPRINT)
        } catch (_: Exception) {
            false
        }
    }

    private fun hasFrontCamera(): Boolean {
        return try {
            packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FRONT)
        } catch (_: Exception) {
            false
        }
    }

    private fun hasFaceHardware(): Boolean {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                packageManager.hasSystemFeature(PackageManager.FEATURE_FACE)
            ) {
                return true
            }
            val manager = BiometricManager.from(this)
            val weakOk = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS
            val hasFp = hasFingerprintHardware()
            weakOk && (!hasFp || hasFrontCamera())
        } catch (_: Exception) {
            false
        }
    }

    private fun enrolledTypesPrefKey(email: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(normalizeBiometricEmail(email).toByteArray(StandardCharsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }
        return "enrolled_types_${hex.take(24)}"
    }

    private fun recordEnrolledBiometricType(email: String, bioType: String) {
        try {
            val prefs = getSharedPreferences(biometricPrefsName, Context.MODE_PRIVATE)
            val key = enrolledTypesPrefKey(email)
            val current = (prefs.getString(key, "") ?: "")
                .split(',')
                .map { it.trim().lowercase(Locale.ROOT) }
                .filter { it.isNotEmpty() }
                .toMutableSet()
            current.add(bioType.lowercase(Locale.ROOT))
            prefs.edit().putString(key, current.joinToString(",")).apply()
        } catch (_: Exception) {
        }
    }

    private fun hasRecordedBiometricType(email: String, bioType: String): Boolean {
        return try {
            val prefs = getSharedPreferences(biometricPrefsName, Context.MODE_PRIVATE)
            val current = (prefs.getString(enrolledTypesPrefKey(email), "") ?: "")
                .split(',')
                .map { it.trim().lowercase(Locale.ROOT) }
                .filter { it.isNotEmpty() }
            current.contains(bioType.lowercase(Locale.ROOT))
        } catch (_: Exception) {
            false
        }
    }

    private fun clearRecordedBiometricTypes(email: String) {
        try {
            val prefs = getSharedPreferences(biometricPrefsName, Context.MODE_PRIVATE)
            prefs.edit().remove(enrolledTypesPrefKey(email)).apply()
        } catch (_: Exception) {
        }
    }

    internal fun buildBiometricCapabilitiesJson(): String {
        val hasFp = hasFingerprintHardware()
        val hasFace = hasFaceHardware()
        val manager = BiometricManager.from(this)
        val strongStatus = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
        val weakStatus = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK)
        val canStrong = strongStatus == BiometricManager.BIOMETRIC_SUCCESS
        val canWeak = weakStatus == BiometricManager.BIOMETRIC_SUCCESS
        val isEnrolled = canStrong || canWeak
        val statusCode = when {
            canStrong || canWeak -> "ready"
            strongStatus == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED ||
                weakStatus == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none_enrolled"
            strongStatus == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE ||
                weakStatus == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "hw_unavailable"
            else -> "no_hardware"
        }
        val mode = when {
            statusCode == "no_hardware" || (!hasFp && !hasFace && !isEnrolled) -> "none"
            hasFp && hasFace -> "both"
            hasFp -> "fingerprint"
            hasFace -> "face"
            isEnrolled -> "platform"
            else -> "none"
        }
        return JSONObject().apply {
            put("supported", mode != "none")
            put("hasFingerprint", hasFp)
            put("hasFace", hasFace)
            put("mode", mode)
            put("isEnrolled", isEnrolled)
            put("strongAvailable", canStrong)
            put("weakAvailable", canWeak)
            put("status", statusCode)
            put("source", "android_native")
        }.toString()
    }

    private fun deleteBiometricKey(email: String) {
        try {
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            val alias = biometricKeyAlias(email)
            if (ks.containsAlias(alias)) {
                ks.deleteEntry(alias)
            }
        } catch (_: Exception) {
        }
    }

    private fun createOrReplaceBiometricKey(email: String): SecretKey? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return null
        deleteBiometricKey(email)
        val alias = biometricKeyAlias(email)
        val keyGenerator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val builder = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_CBC)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_PKCS7)
            .setUserAuthenticationRequired(true)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            builder.setInvalidatedByBiometricEnrollment(true)
        }
        keyGenerator.init(builder.build())
        return keyGenerator.generateKey()
    }

    private fun getExistingBiometricKey(email: String): SecretKey? {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val alias = biometricKeyAlias(email)
        if (!ks.containsAlias(alias)) return null
        return ks.getKey(alias, null) as? SecretKey
    }

    private fun buildBiometricCipherForKey(key: SecretKey): Cipher {
        val cipher = Cipher.getInstance(
            "${KeyProperties.KEY_ALGORITHM_AES}/${KeyProperties.BLOCK_MODE_CBC}/${KeyProperties.ENCRYPTION_PADDING_PKCS7}"
        )
        cipher.init(Cipher.ENCRYPT_MODE, key)
        return cipher
    }

    private fun emitBiometricResult(
        action: String,
        ok: Boolean,
        email: String,
        biometricType: String,
        errorCode: String = "",
        errorMessage: String = ""
    ) {
        if (!::webView.isInitialized) return
        val detail = JSONObject().apply {
            put("action", action)
            put("ok", ok)
            put("email", normalizeBiometricEmail(email))
            put("biometricType", biometricType)
            put("errorCode", errorCode)
            put("errorMessage", errorMessage)
        }.toString()
        runOnUiThread {
            try {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('sigre-biometric-result',{detail:$detail}));",
                    null
                )
            } catch (_: Exception) {
            }
        }
    }

    private fun promptLabelForType(preferredType: String): String {
        return when (preferredType.lowercase(Locale.ROOT).trim()) {
            "face" -> "Face ID"
            "fingerprint" -> "Impressão digital"
            else -> "Biometria"
        }
    }

    internal fun enrollBiometricForUser(email: String, preferredType: String) {
        val cleanEmail = normalizeBiometricEmail(email)
        val bioType = preferredType.lowercase(Locale.ROOT).trim().ifEmpty { "platform" }
        val isFaceRequest = bioType == "face"
        if (cleanEmail.isEmpty()) {
            emitBiometricResult("enroll", false, cleanEmail, bioType, "invalid_email", "Conta inválida.")
            return
        }
        val manager = BiometricManager.from(this)
        val strongOk = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
        val weakOk = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS
        if (!strongOk && !weakOk) {
            emitBiometricResult(
                "enroll",
                false,
                cleanEmail,
                bioType,
                "not_enrolled",
                "Nenhuma impressão digital ou Face ID configurado nas definições do telefone."
            )
            return
        }

        // Face ID na maioria dos Android OEM usa BIOMETRIC_WEAK (Classe 2) sem CryptoObject;
        // Impressão digital usa BIOMETRIC_STRONG (Classe 3) + chave dedicada no AndroidKeyStore.
        val useStrongKeystore = !isFaceRequest && strongOk && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
        val allowedAuth = if (useStrongKeystore) {
            BiometricManager.Authenticators.BIOMETRIC_STRONG
        } else {
            BiometricManager.Authenticators.BIOMETRIC_WEAK
        }

        val executor = ContextCompat.getMainExecutor(this)
        val label = promptLabelForType(bioType)
        val promptInfoBuilder = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Vincular $label")
            .setSubtitle("SIGRE Quêssua • $cleanEmail")
            .setNegativeButtonText("Cancelar")
            .setAllowedAuthenticators(allowedAuth)

        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                super.onAuthenticationSucceeded(result)
                recordEnrolledBiometricType(cleanEmail, bioType)
                emitBiometricResult("enroll", true, cleanEmail, bioType)
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                super.onAuthenticationError(errorCode, errString)
                val code = if (errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON || errorCode == BiometricPrompt.ERROR_USER_CANCELED) {
                    "cancelled"
                } else {
                    "auth_error"
                }
                emitBiometricResult("enroll", false, cleanEmail, bioType, code, errString.toString())
            }

            override fun onAuthenticationFailed() {
                super.onAuthenticationFailed()
                emitBiometricResult("enroll", false, cleanEmail, bioType, "not_recognized", "Biometria não reconhecida pelo dispositivo.")
            }
        }

        val biometricPrompt = BiometricPrompt(this, executor, callback)
        if (useStrongKeystore) {
            try {
                val key = createOrReplaceBiometricKey(cleanEmail)
                if (key == null) {
                    emitBiometricResult("enroll", false, cleanEmail, bioType, "keystore_unavailable", "Armazenamento seguro indisponível.")
                    return
                }
                val cipher = buildBiometricCipherForKey(key)
                biometricPrompt.authenticate(promptInfoBuilder.build(), BiometricPrompt.CryptoObject(cipher))
            } catch (_: Exception) {
                deleteBiometricKey(cleanEmail)
                emitBiometricResult("enroll", false, cleanEmail, bioType, "keystore_error", "Não foi possível criar a chave biométrica segura.")
            }
        } else {
            biometricPrompt.authenticate(promptInfoBuilder.build())
        }
    }

    internal fun authenticateBiometricForUser(email: String, preferredType: String) {
        val cleanEmail = normalizeBiometricEmail(email)
        val bioType = preferredType.lowercase(Locale.ROOT).trim().ifEmpty { "platform" }
        val isFaceRequest = bioType == "face"
        if (cleanEmail.isEmpty()) {
            emitBiometricResult("authenticate", false, cleanEmail, bioType, "invalid_email", "Conta inválida.")
            return
        }
        val manager = BiometricManager.from(this)
        val strongOk = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
        val weakOk = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS
        if (!strongOk && !weakOk) {
            emitBiometricResult("authenticate", false, cleanEmail, bioType, "not_available", "Biometria indisponível neste dispositivo.")
            return
        }

        val useStrongKeystore = !isFaceRequest && strongOk && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
        val allowedAuth = if (useStrongKeystore) {
            BiometricManager.Authenticators.BIOMETRIC_STRONG
        } else {
            BiometricManager.Authenticators.BIOMETRIC_WEAK
        }

        val executor = ContextCompat.getMainExecutor(this)
        val label = promptLabelForType(bioType)
        val promptInfo = BiometricPrompt.PromptInfo.Builder()
            .setTitle("Entrar com $label")
            .setSubtitle("SIGRE Quêssua • $cleanEmail")
            .setNegativeButtonText("Usar palavra-passe")
            .setAllowedAuthenticators(allowedAuth)
            .build()

        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                super.onAuthenticationSucceeded(result)
                emitBiometricResult("authenticate", true, cleanEmail, bioType)
            }

            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                super.onAuthenticationError(errorCode, errString)
                val code = if (errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON || errorCode == BiometricPrompt.ERROR_USER_CANCELED) {
                    "cancelled"
                } else {
                    "auth_error"
                }
                emitBiometricResult("authenticate", false, cleanEmail, bioType, code, errString.toString())
            }

            override fun onAuthenticationFailed() {
                super.onAuthenticationFailed()
                emitBiometricResult("authenticate", false, cleanEmail, bioType, "not_recognized", "A biometria apresentada não corresponde à registada neste telefone.")
            }
        }

        val biometricPrompt = BiometricPrompt(this, executor, callback)
        if (useStrongKeystore) {
            try {
                val existingKey = getExistingBiometricKey(cleanEmail)
                if (existingKey == null) {
                    emitBiometricResult(
                        "authenticate",
                        false,
                        cleanEmail,
                        bioType,
                        "key_missing",
                        "Inicie sessão com palavra-passe para voltar a vincular a biometria."
                    )
                    return
                }
                val cipher = buildBiometricCipherForKey(existingKey)
                biometricPrompt.authenticate(promptInfo, BiometricPrompt.CryptoObject(cipher))
            } catch (_: KeyPermanentlyInvalidatedException) {
                deleteBiometricKey(cleanEmail)
                emitBiometricResult(
                    "authenticate",
                    false,
                    cleanEmail,
                    bioType,
                    "key_invalidated",
                    "Foi registada uma nova impressão digital ou Face ID no telefone. Por segurança, entre com a palavra-passe e volte a vincular."
                )
            } catch (_: Exception) {
                emitBiometricResult(
                    "authenticate",
                    false,
                    cleanEmail,
                    bioType,
                    "keystore_error",
                    "Não foi possível validar a biometria guardada no sistema."
                )
            }
        } else {
            val hasFaceBinding = hasRecordedBiometricType(cleanEmail, bioType) || getExistingBiometricKey(cleanEmail) != null
            if (!hasFaceBinding) {
                emitBiometricResult(
                    "authenticate",
                    false,
                    cleanEmail,
                    bioType,
                    "key_missing",
                    "Inicie sessão com palavra-passe para voltar a vincular o Face ID."
                )
                return
            }
            biometricPrompt.authenticate(promptInfo)
        }
    }

    internal fun removeBiometricForUser(email: String) {
        deleteBiometricKey(email)
        clearRecordedBiometricTypes(email)
    }

    internal fun openSystemAppSettings() {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        } catch (_: Exception) {
            Toast.makeText(this, getString(R.string.settings_open_error), Toast.LENGTH_SHORT).show()
        }
    }

    override fun onDestroy() {
        try {
            connectivityCallback?.let { cb ->
                val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                cm?.unregisterNetworkCallback(cb)
            }
            connectivityCallback = null
        } catch (_: Exception) {
        }
        probeExecutor.shutdownNow()
        handler.removeCallbacks(hideSplashRunnable)
        pendingWebPermissionRequest?.deny()
        pendingWebPermissionRequest = null
        pendingGeolocationCallback = null
        pendingGeolocationOrigin = null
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
                activity.probeLivePortalAndLoad()
            }
        }

        @JavascriptInterface
        fun promoteToLivePortal() {
            activity.runOnUiThread {
                activity.probeLivePortalAndLoad()
            }
        }

        @JavascriptInterface
        fun getPermissionStatus(): String = activity.buildPermissionStatusJson()

        @JavascriptInterface
        fun requestAllPermissions() {
            activity.runOnUiThread {
                activity.launchNativePermissionPrompt(activity.getMissingRuntimePermissions())
            }
        }

        @JavascriptInterface
        fun requestPermission(permissionKey: String) {
            activity.runOnUiThread {
                val target = activity.getPermissionsForKey(permissionKey)
                if (target.isEmpty()) {
                    activity.notifyWebPermissionsUpdated()
                } else {
                    activity.launchNativePermissionPrompt(target)
                }
            }
        }

        @JavascriptInterface
        fun openAppSettings() {
            activity.runOnUiThread {
                activity.openSystemAppSettings()
            }
        }

        @JavascriptInterface
        fun showSystemNotification(id: String, title: String, body: String, route: String) {
            activity.runOnUiThread {
                activity.showNativeNotification(id, title, body, route)
            }
        }

        @JavascriptInterface
        fun getBiometricCapabilities(): String = activity.buildBiometricCapabilitiesJson()

        @JavascriptInterface
        fun enrollBiometric(email: String, preferredType: String) {
            activity.runOnUiThread {
                activity.enrollBiometricForUser(email, preferredType)
            }
        }

        @JavascriptInterface
        fun authenticateBiometric(email: String, preferredType: String) {
            activity.runOnUiThread {
                activity.authenticateBiometricForUser(email, preferredType)
            }
        }

        @JavascriptInterface
        fun removeBiometric(email: String) {
            activity.runOnUiThread {
                activity.removeBiometricForUser(email)
            }
        }
    }
}


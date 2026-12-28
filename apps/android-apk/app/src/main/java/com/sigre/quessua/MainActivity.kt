package com.sigre.quessua

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var splashOverlay: View
    private lateinit var offlineContainer: View
    private lateinit var retryButton: Button

    private val handler = Handler(Looper.getMainLooper())
    private var splashHidden = false
    private var hasLoadError = false

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var cameraPhotoUri: Uri? = null

    private val allowedInternalHosts = setOf(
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
                if (data == null || (data.data == null && data.clipData == null)) {
                    cameraPhotoUri?.let { uri -> results = arrayOf(uri) }
                } else {
                    val clipData = data.clipData
                    if (clipData != null) {
                        results = Array(clipData.itemCount) { i -> clipData.getItemAt(i).uri }
                    } else if (data.data != null) {
                        results = arrayOf(data.data!!)
                    }
                }
            }

            callback.onReceiveValue(results)
            filePathCallback = null
            cameraPhotoUri = null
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
            val bottomInset = maxOf(systemBars.bottom, ime.bottom)
            view.setPadding(systemBars.left, systemBars.top, systemBars.right, bottomInset)
            insets
        }

        webView = findViewById(R.id.sigreWebView)
        splashOverlay = findViewById(R.id.splashOverlay)
        offlineContainer = findViewById(R.id.offlineContainer)
        retryButton = findViewById(R.id.retryButton)

        retryButton.setOnClickListener {
            loadInitialUrl()
        }

        configureWebView()
        setupBackNavigation()

        // Failsafe: nunca prender o utilizador no ecrã de arranque se a rede estiver lenta.
        handler.postDelayed(hideSplashRunnable, 4500L)

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
            hideSplashOverlay()
        } else {
            val targetUrl = resolveStartUrl(intent)
            loadUrlWithConnectivityCheck(targetUrl)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepLinkUrl = resolveStartUrl(intent)
        if (deepLinkUrl != BuildConfig.SIGRE_ENTRY_URL) {
            loadUrlWithConnectivityCheck(deepLinkUrl)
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
            allowFileAccess = true
            allowContentAccess = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "$userAgentString SIGREAndroidAPK/${BuildConfig.VERSION_NAME}"
        }

        webView.overScrollMode = View.OVER_SCROLL_NEVER
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false

        webView.addJavascriptInterface(SigreAndroidBridge(this), "AndroidInterface")

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            enqueueDownload(url, userAgent, contentDisposition, mimeType)
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                openFileOrCameraChooser(fileChooserParams)
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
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

                if (scheme != "http" && scheme != "https") {
                    return true
                }

                val host = uri.host?.lowercase(Locale.ROOT) ?: ""
                val isAllowed = allowedInternalHosts.any { allowed ->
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
                hasLoadError = false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                CookieManager.getInstance().flush()
                if (!hasLoadError) {
                    offlineContainer.visibility = View.GONE
                    webView.visibility = View.VISIBLE
                }
                hideSplashOverlay()
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    hasLoadError = true
                    showOfflineState()
                    hideSplashOverlay()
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

    private fun resolveStartUrl(intent: Intent?): String {
        val data = intent?.data
        if (data != null && data.host?.equals("sigredmedoquessua.com", ignoreCase = true) == true) {
            val builder = data.buildUpon()
            if (data.getQueryParameter("platform") == null) {
                builder.appendQueryParameter("platform", "apk")
            }
            return builder.build().toString()
        }
        return BuildConfig.SIGRE_ENTRY_URL
    }

    private fun loadInitialUrl() {
        loadUrlWithConnectivityCheck(BuildConfig.SIGRE_ENTRY_URL)
    }

    private fun loadUrlWithConnectivityCheck(url: String) {
        if (!isNetworkAvailable()) {
            showOfflineState()
            hideSplashOverlay()
            return
        }
        hasLoadError = false
        offlineContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    private fun showOfflineState() {
        webView.visibility = View.INVISIBLE
        offlineContainer.visibility = View.VISIBLE
    }

    private fun hideSplashOverlay() {
        if (splashHidden) return
        splashHidden = true
        handler.removeCallbacks(hideSplashRunnable)
        splashOverlay.animate()
            .alpha(0f)
            .setDuration(220L)
            .withEndAction { splashOverlay.visibility = View.GONE }
            .start()
    }

    private fun openFileOrCameraChooser(fileChooserParams: WebChromeClient.FileChooserParams?) {
        val contentIntent = try {
            fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
        } catch (_: Exception) {
            Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
        }

        val acceptsImages = fileChooserParams?.acceptTypes?.any {
            it.contains("image", ignoreCase = true) || it.isBlank()
        } ?: true

        val extraIntents = mutableListOf<Intent>()
        if (acceptsImages) {
            val cameraIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            if (cameraIntent.resolveActivity(packageManager) != null) {
                try {
                    val photoFile = createImageFile()
                    val photoUri = FileProvider.getUriForFile(
                        this,
                        "${packageName}.fileprovider",
                        photoFile
                    )
                    cameraPhotoUri = photoUri
                    cameraIntent.putExtra(MediaStore.EXTRA_OUTPUT, photoUri)
                    cameraIntent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                    extraIntents.add(cameraIntent)
                } catch (_: Exception) {
                    cameraPhotoUri = null
                }
            }
        }

        val chooserIntent = Intent(Intent.ACTION_CHOOSER).apply {
            putExtra(Intent.EXTRA_INTENT, contentIntent)
            putExtra(Intent.EXTRA_TITLE, getString(R.string.chooser_title))
            if (extraIntents.isNotEmpty()) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, extraIntents.toTypedArray())
            }
        }

        try {
            fileChooserLauncher.launch(chooserIntent)
        } catch (_: ActivityNotFoundException) {
            filePathCallback?.onReceiveValue(null)
            filePathCallback = null
            Toast.makeText(this, getString(R.string.file_picker_error), Toast.LENGTH_SHORT).show()
        }
    }

    private fun createImageFile(): File {
        val timestamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val dir = getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: cacheDir
        return File.createTempFile("SIGRE_${timestamp}_", ".jpg", dir)
    }

    private fun enqueueDownload(
        url: String,
        userAgent: String,
        contentDisposition: String,
        mimeType: String
    ) {
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            Toast.makeText(this, getString(R.string.download_unsupported), Toast.LENGTH_SHORT).show()
            return
        }

        try {
            val fileName = URLUtil.guessFileName(url, contentDisposition, mimeType)
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setMimeType(mimeType)
                val cookies = CookieManager.getInstance().getCookie(url)
                if (!cookies.isNullOrBlank()) {
                    addRequestHeader("cookie", cookies)
                }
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

    private fun isNetworkAvailable(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = cm.activeNetwork ?: return false
        val capabilities = cm.getNetworkCapabilities(network) ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } else {
            true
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
        fun getAppVersion(): String = BuildConfig.VERSION_NAME

        @JavascriptInterface
        fun isNativeShell(): Boolean = true

        @JavascriptInterface
        fun showToast(message: String) {
            activity.runOnUiThread {
                Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            if (url.startsWith("https://") || url.startsWith("http://") ||
                url.startsWith("mailto:") || url.startsWith("tel:")
            ) {
                activity.runOnUiThread {
                    activity.openExternalIntent(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
            }
        }

        @JavascriptInterface
        fun reloadApp() {
            activity.runOnUiThread {
                activity.loadInitialUrl()
            }
        }
    }
}

package com.sigre.quessua;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.fingerprint.FingerprintManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

public class MainActivity extends Activity {

    private static final String LIVE_HOST = "sigredmedoquessua.com";
    private static final String LIVE_WWW_HOST = "www.sigredmedoquessua.com";
    private static final String LIVE_PORTAL_ENTRY_URL = "https://" + LIVE_HOST + "/?platform=apk";
    private static final String VERSION_CHECK_URL = "https://" + LIVE_HOST + "/version.json";
    private static final String LOCAL_ASSET_HOST = "appassets.androidplatform.net";
    private static final String LOCAL_ENTRY_URL = "https://" + LOCAL_ASSET_HOST + "/www/index.html";
    private static final String OFFLINE_URL = "https://" + LOCAL_ASSET_HOST + "/offline.html";
    private static final int FILE_CHOOSER_REQ_CODE = 4201;
    private static final int PERMISSIONS_REQ_CODE = 4202;
    private static final String PERMISSIONS_PREFS_NAME = "sigre_permissions_prefs";
    private static final String BIOMETRIC_PREFS_NAME = "sigre_biometric_prefs";
    private static final String PERMISSIONS_PROMPT_VERSION_KEY = "permissions_prompt_version";
    private static final int CURRENT_PERMISSIONS_PROMPT_VERSION = 2;
    private static final String NOTIFICATION_CHANNEL_ID = "sigre_official_alerts";

    private static final String NATIVE_INJECT_JS =
            "(function(){"
            + "try{"
            + "window.__SIGRE_NATIVE__='android';"
            + "window.__SIGRE_STANDALONE_PLATFORM__='apk';"
            + "if(document.documentElement){document.documentElement.classList.add('sigre-native-app');}"
            + "if(!document.getElementById('sigre-native-hide-preview')){"
            + "var st=document.createElement('style');"
            + "st.id='sigre-native-hide-preview';"
            + "st.textContent='#preview-env-switcher,#preview-env-switcher-expand,#navbar-admin-aplicativos-btn,#rail-admin-aplicativos,#m-admin-aplicativos{display:none!important;}';"
            + "(document.head||document.documentElement).appendChild(st);"
            + "}"
            + "if(!window.__SIGRE_ANDROID_HOOKS__){"
            + "window.__SIGRE_ANDROID_HOOKS__=true;"
            + "document.addEventListener('contextmenu',function(ev){"
            + "var t=ev.target;"
            + "if(!t||!t.closest)return;"
            + "var editable=t.closest('input,textarea,select,[contenteditable=\"true\"],[contenteditable=\"\"]');"
            + "var sel=window.getSelection?String(window.getSelection()).trim():'';"
            + "if(!editable&&!sel){ev.preventDefault();}"
            + "},true);"
            + "var isExtContact=function(href){"
            + "if(!href)return false;"
            + "var l=String(href).trim().toLowerCase();"
            + "if(l.indexOf('mailto:')===0||l.indexOf('tel:')===0||l.indexOf('sms:')===0||l.indexOf('smsto:')===0||l.indexOf('whatsapp:')===0)return true;"
            + "if(l.indexOf('https://wa.me/')===0||l.indexOf('http://wa.me/')===0||l.indexOf('https://api.whatsapp.com/')===0||l.indexOf('https://web.whatsapp.com/')===0)return true;"
            + "return false;"
            + "};"
            + "var isInAppOrigin=function(u){"
            + "var l=String(u||'').trim().toLowerCase();"
            + "return l.indexOf('appassets.androidplatform.net')!==-1||l.indexOf('accounts.google.com')!==-1||l.indexOf('.firebaseapp.com')!==-1||l.indexOf('sigredmedoquessua.com')!==-1;"
            + "};"
            + "var origOpen=window.open;"
            + "window.open=function(u,t,f){"
            + "if(typeof u==='string'&&u.trim()){"
            + "var s=u.trim();"
            + "if(isExtContact(s)||(/^https?:\\/\\//i.test(s)&&!isInAppOrigin(s))){"
            + "if(window.SigreNative&&window.SigreNative.openExternalUrl){window.SigreNative.openExternalUrl(s);return null;}"
            + "}"
            + "}"
            + "return origOpen?origOpen.apply(window,arguments):null;"
            + "};"
            + "document.addEventListener('click',function(ev){"
            + "var el=ev.target&&ev.target.closest?ev.target.closest('a[href]'):null;"
            + "if(!el)return;"
            + "var raw=el.getAttribute('href')||'';"
            + "var href=el.href||raw;"
            + "if(!href)return;"
            + "if(href.indexOf('blob:')===0||href.indexOf('data:')===0){"
            + "var dlName=el.getAttribute('download')||'SIGRE-Documento.pdf';"
            + "ev.preventDefault();"
            + "fetch(href).then(function(r){return r.blob();}).then(function(b){"
            + "var fr=new FileReader();"
            + "fr.onloadend=function(){"
            + "if(window.SigreNative&&window.SigreNative.saveBase64File){"
            + "window.SigreNative.saveBase64File(String(fr.result||''),dlName,b.type||'application/octet-stream');"
            + "}"
            + "};"
            + "fr.readAsDataURL(b);"
            + "}).catch(function(){});"
            + "return;"
            + "}"
            + "var target=(el.getAttribute('target')||'').toLowerCase();"
            + "var isOtherHost=/^https?:\\/\\//i.test(href)&&!isInAppOrigin(href);"
            + "if(isExtContact(raw)||isExtContact(href)||(target==='_blank'&&isOtherHost)){"
            + "ev.preventDefault();"
            + "ev.stopPropagation();"
            + "if(window.SigreNative&&window.SigreNative.openExternalUrl){window.SigreNative.openExternalUrl(isExtContact(raw)?raw:href);}"
            + "}"
            + "},true);"
            + "}"
            + "}catch(e){}"
            + "})();";

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private boolean showingOffline = false;
    private ConnectivityManager.NetworkCallback networkCallback;
    private PermissionRequest pendingWebPermissionRequest;
    private GeolocationPermissions.Callback pendingGeolocationCallback;
    private String pendingGeolocationOrigin;
    private boolean permissionRequestInFlight = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService probeExecutor = Executors.newSingleThreadExecutor();
    private String pendingNotifRoute;
    private String pendingNotifId;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.WHITE);
        window.setNavigationBarColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int flags = window.getDecorView().getSystemUiVisibility() | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            window.getDecorView().setSystemUiVisibility(flags);
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setGeolocationEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setHapticFeedbackEnabled(true);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        SigreNativeBridge bridge = new SigreNativeBridge();
        webView.addJavascriptInterface(bridge, "SigreNative");
        webView.addJavascriptInterface(bridge, "AndroidInterface");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && LOCAL_ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
                    String p = uri.getPath();
                    if (p == null) p = "/";
                    if ("/api".equals(p) || p.startsWith("/api/") || p.startsWith("/socket.io")) {
                        byte[] jsonBytes = "{\"success\":false,\"staticCdnMode\":true,\"error\":\"standalone_local_api_disabled\"}"
                                .getBytes(StandardCharsets.UTF_8);
                        Map<String, String> apiHeaders = new HashMap<>();
                        apiHeaders.put("Cache-Control", "no-store");
                        apiHeaders.put("Access-Control-Allow-Origin", "*");
                        return new WebResourceResponse(
                                "application/json",
                                "UTF-8",
                                404,
                                "Not Found",
                                apiHeaders,
                                new java.io.ByteArrayInputStream(jsonBytes)
                        );
                    }
                    if ("/offline.html".equals(p) || "/sigre-icon.png".equals(p)) {
                        return openLocalAsset(p.substring(1));
                    }
                    String normalized;
                    if (p.isEmpty() || "/".equals(p)) {
                        normalized = "www/index.html";
                    } else if (p.startsWith("/www/")) {
                        normalized = p.substring(1);
                    } else {
                        normalized = "www" + p;
                    }
                    if (!normalized.contains("..")) {
                        WebResourceResponse res = openLocalAsset(normalized);
                        if (res != null) return res;
                        String lastSeg = normalized.substring(normalized.lastIndexOf('/') + 1);
                        if (!lastSeg.contains(".")) {
                            WebResourceResponse spaFallback = openLocalAsset("www/index.html");
                            if (spaFallback != null) return spaFallback;
                        }
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                return handleNavigationUri(uri);
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                view.evaluateJavascript(NATIVE_INJECT_JS, null);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                view.evaluateJavascript(NATIVE_INJECT_JS, null);
                if (url != null && (url.contains(LOCAL_ASSET_HOST) || url.contains(LIVE_HOST))) {
                    showingOffline = false;
                }
                notifyWebPermissionsUpdated();
                flushPendingNotificationRoute();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    Uri u = request.getUrl();
                    if (u != null && (LIVE_HOST.equalsIgnoreCase(u.getHost()) || LIVE_WWW_HOST.equalsIgnoreCase(u.getHost()))) {
                        if (hasBundledApp()) {
                            view.loadUrl(LOCAL_ENTRY_URL);
                        } else {
                            showingOffline = true;
                            view.loadUrl(OFFLINE_URL);
                        }
                    }
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView tempWebView = new WebView(MainActivity.this);
                tempWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                        Uri u = req != null ? req.getUrl() : null;
                        if (u != null) {
                            if (isLivePortalHost(u.getHost())) {
                                webView.loadUrl(u.toString());
                            } else {
                                openExternalUri(u);
                            }
                        }
                        v.destroy();
                        return true;
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(tempWebView);
                resultMsg.sendToTarget();
                return true;
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQ_CODE);
                    return true;
                } catch (Exception e) {
                    MainActivity.this.filePathCallback = null;
                    return false;
                }
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                if (request == null) return;
                runOnUiThread(() -> {
                    List<String> missing = new ArrayList<>();
                    String[] resources = request.getResources();
                    if (resources != null) {
                        for (String res : resources) {
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res) && !hasPermission(Manifest.permission.CAMERA)) {
                                missing.add(Manifest.permission.CAMERA);
                            } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res) && !hasPermission(Manifest.permission.RECORD_AUDIO)) {
                                missing.add(Manifest.permission.RECORD_AUDIO);
                            }
                        }
                    }
                    if (missing.isEmpty()) {
                        request.grant(resources != null ? resources : new String[0]);
                    } else {
                        if (pendingWebPermissionRequest != null) {
                            pendingWebPermissionRequest.deny();
                        }
                        pendingWebPermissionRequest = request;
                        launchNativePermissionPrompt(missing);
                    }
                });
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(final String origin, final GeolocationPermissions.Callback callback) {
                if (origin == null || callback == null) return;
                if (hasLocationPermission()) {
                    callback.invoke(origin, true, false);
                } else {
                    if (pendingGeolocationCallback != null && pendingGeolocationOrigin != null) {
                        pendingGeolocationCallback.invoke(pendingGeolocationOrigin, false, false);
                    }
                    pendingGeolocationOrigin = origin;
                    pendingGeolocationCallback = callback;
                    List<String> locPerms = new ArrayList<>();
                    locPerms.add(Manifest.permission.ACCESS_FINE_LOCATION);
                    locPerms.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                    launchNativePermissionPrompt(locPerms);
                }
            }
        });

        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            if (url == null) return;
            if (url.startsWith("data:")) {
                int comma = url.indexOf(',');
                if (comma > 0) {
                    String safeMime = (mimeType != null && !mimeType.isEmpty()) ? mimeType : "application/pdf";
                    String ext = safeMime.contains("sheet") || safeMime.contains("excel") ? ".xlsx" : ".pdf";
                    saveBase64Document("SIGRE-Documento-" + System.currentTimeMillis() + ext, url.substring(comma + 1), safeMime);
                }
            } else if (url.startsWith("http://") || url.startsWith("https://")) {
                openExternalUri(Uri.parse(url));
            }
        });

        registerNetworkReconnectObserver();
        createNotificationChannel();
        captureNotificationIntent(getIntent());

        probeLivePortalAndLoad();

        mainHandler.postDelayed(this::maybeRequestStartupPermissions, 900L);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureNotificationIntent(intent);
        flushPendingNotificationRoute();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            notifyWebPermissionsUpdated();
            flushPendingNotificationRoute();
        }
    }

    private boolean hasPermission(String permission) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasLocationPermission() {
        return hasPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                || hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION);
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return hasPermission(Manifest.permission.POST_NOTIFICATIONS);
        }
        return true;
    }

    private boolean hasStoragePermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return hasPermission(Manifest.permission.READ_MEDIA_IMAGES);
        }
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            return hasPermission(Manifest.permission.READ_EXTERNAL_STORAGE)
                    && hasPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        }
        return hasPermission(Manifest.permission.READ_EXTERNAL_STORAGE);
    }

    private List<String> getRequiredRuntimePermissions() {
        List<String> list = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            list.add(Manifest.permission.POST_NOTIFICATIONS);
            list.add(Manifest.permission.READ_MEDIA_IMAGES);
        } else {
            list.add(Manifest.permission.READ_EXTERNAL_STORAGE);
            if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
                list.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
            }
        }
        list.add(Manifest.permission.CAMERA);
        list.add(Manifest.permission.RECORD_AUDIO);
        list.add(Manifest.permission.ACCESS_FINE_LOCATION);
        list.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        return list;
    }

    private List<String> getMissingRuntimePermissions() {
        List<String> missing = new ArrayList<>();
        for (String perm : getRequiredRuntimePermissions()) {
            if (!hasPermission(perm)) {
                missing.add(perm);
            }
        }
        return missing;
    }

    private List<String> getPermissionsForKey(String key) {
        List<String> list = new ArrayList<>();
        String k = key == null ? "" : key.trim().toLowerCase(Locale.ROOT);
        if ("notifications".equals(k)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                list.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        } else if ("camera".equals(k)) {
            list.add(Manifest.permission.CAMERA);
        } else if ("microphone".equals(k)) {
            list.add(Manifest.permission.RECORD_AUDIO);
        } else if ("location".equals(k)) {
            list.add(Manifest.permission.ACCESS_FINE_LOCATION);
            list.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        } else if ("storage".equals(k)) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                list.add(Manifest.permission.READ_MEDIA_IMAGES);
            } else {
                list.add(Manifest.permission.READ_EXTERNAL_STORAGE);
                if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
                    list.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
                }
            }
        }
        return list;
    }

    private void launchNativePermissionPrompt(List<String> permissions) {
        Set<String> uniqueMissing = new LinkedHashSet<>();
        for (String perm : permissions) {
            if (!hasPermission(perm)) {
                uniqueMissing.add(perm);
            }
        }
        if (uniqueMissing.isEmpty()) {
            notifyWebPermissionsUpdated();
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || permissionRequestInFlight) return;
        permissionRequestInFlight = true;
        try {
            requestPermissions(uniqueMissing.toArray(new String[0]), PERMISSIONS_REQ_CODE);
        } catch (Exception e) {
            permissionRequestInFlight = false;
            notifyWebPermissionsUpdated();
        }
    }

    private void maybeRequestStartupPermissions() {
        SharedPreferences prefs = getSharedPreferences(PERMISSIONS_PREFS_NAME, Context.MODE_PRIVATE);
        int savedVersion = prefs.getInt(PERMISSIONS_PROMPT_VERSION_KEY, 0);
        List<String> missing = getMissingRuntimePermissions();
        if (missing.isEmpty()) {
            if (savedVersion < CURRENT_PERMISSIONS_PROMPT_VERSION) {
                prefs.edit().putInt(PERMISSIONS_PROMPT_VERSION_KEY, CURRENT_PERMISSIONS_PROMPT_VERSION).apply();
            }
            return;
        }
        if (savedVersion < CURRENT_PERMISSIONS_PROMPT_VERSION) {
            prefs.edit().putInt(PERMISSIONS_PROMPT_VERSION_KEY, CURRENT_PERMISSIONS_PROMPT_VERSION).apply();
            launchNativePermissionPrompt(missing);
        }
    }

    private void flushPendingWebPermissionRequest() {
        if (pendingWebPermissionRequest == null) return;
        PermissionRequest req = pendingWebPermissionRequest;
        pendingWebPermissionRequest = null;
        List<String> allowed = new ArrayList<>();
        String[] resources = req.getResources();
        if (resources != null) {
            for (String res : resources) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                    if (hasPermission(Manifest.permission.CAMERA)) allowed.add(res);
                } else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                    if (hasPermission(Manifest.permission.RECORD_AUDIO)) allowed.add(res);
                } else {
                    allowed.add(res);
                }
            }
        }
        if (!allowed.isEmpty()) {
            req.grant(allowed.toArray(new String[0]));
        } else {
            req.deny();
        }
    }

    private void flushPendingGeolocationRequest() {
        if (pendingGeolocationCallback == null || pendingGeolocationOrigin == null) return;
        GeolocationPermissions.Callback cb = pendingGeolocationCallback;
        String origin = pendingGeolocationOrigin;
        pendingGeolocationCallback = null;
        pendingGeolocationOrigin = null;
        cb.invoke(origin, hasLocationPermission(), false);
    }

    private String buildPermissionStatusJson() {
        try {
            boolean notifGranted = hasNotificationPermission();
            boolean cameraGranted = hasPermission(Manifest.permission.CAMERA);
            boolean micGranted = hasPermission(Manifest.permission.RECORD_AUDIO);
            boolean locGranted = hasLocationPermission();
            boolean storageGranted = hasStoragePermission();
            boolean allGranted = notifGranted && cameraGranted && micGranted && locGranted && storageGranted;

            JSONObject perms = new JSONObject();
            perms.put("notifications", notifGranted ? "granted" : "denied");
            perms.put("camera", cameraGranted ? "granted" : "denied");
            perms.put("microphone", micGranted ? "granted" : "denied");
            perms.put("location", locGranted ? "granted" : "denied");
            perms.put("storage", storageGranted ? "granted" : "denied");

            JSONObject root = new JSONObject();
            root.put("hasNativePermissionPrompt", true);
            root.put("canOpenAppSettings", true);
            root.put("allGranted", allGranted);
            root.put("androidSdk", Build.VERSION.SDK_INT);
            root.put("promptVersion", CURRENT_PERMISSIONS_PROMPT_VERSION);
            root.put("permissions", perms);
            return root.toString();
        } catch (Exception e) {
            return "{\"hasNativePermissionPrompt\":true,\"canOpenAppSettings\":true,\"allGranted\":false}";
        }
    }

    private void notifyWebPermissionsUpdated() {
        if (webView == null) return;
        final String payload = buildPermissionStatusJson();
        runOnUiThread(() -> {
            if (webView == null) return;
            try {
                webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sigre-permissions-updated',{detail:" + payload + "}));",
                        null
                );
            } catch (Exception ignored) {
            }
        });
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (manager == null) return;
                NotificationChannel channel = new NotificationChannel(
                        NOTIFICATION_CHANNEL_ID,
                        "SIGRE Quêssua — Avisos",
                        NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Alertas oficiais da DME, novos alunos, pedidos de declaração e homologações.");
                channel.enableVibration(true);
                channel.setShowBadge(true);
                manager.createNotificationChannel(channel);
            } catch (Exception ignored) {
            }
        }
    }

    private void captureNotificationIntent(Intent intent) {
        if (intent == null) return;
        String route = intent.getStringExtra("sigre_notif_route");
        String notifId = intent.getStringExtra("sigre_notif_id");
        if ((route != null && !route.trim().isEmpty()) || (notifId != null && !notifId.trim().isEmpty())) {
            pendingNotifRoute = route != null ? route.trim() : "";
            pendingNotifId = notifId != null ? notifId.trim() : "";
            intent.removeExtra("sigre_notif_route");
            intent.removeExtra("sigre_notif_id");
        }
    }

    private void flushPendingNotificationRoute() {
        if (webView == null) return;
        if ((pendingNotifRoute == null || pendingNotifRoute.isEmpty()) && (pendingNotifId == null || pendingNotifId.isEmpty())) {
            return;
        }
        final String route = pendingNotifRoute != null ? pendingNotifRoute : "";
        final String id = pendingNotifId != null ? pendingNotifId : "";
        pendingNotifRoute = null;
        pendingNotifId = null;
        try {
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("route", route);
            final String payload = obj.toString();
            runOnUiThread(() -> {
                if (webView == null) return;
                webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sigre-notification-click',{detail:" + payload + "}));",
                        null
                );
            });
        } catch (Exception ignored) {
        }
    }

    private void showNativeNotification(String id, String title, String body, String route) {
        if (!hasNotificationPermission()) return;
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;
            String safeId = (id != null && !id.trim().isEmpty()) ? id.trim() : "sigre-" + System.currentTimeMillis();
            String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "SIGRE Quêssua";
            if (safeTitle.length() > 120) safeTitle = safeTitle.substring(0, 120);
            String safeBody = body != null ? body.trim() : "";
            if (safeBody.length() > 300) safeBody = safeBody.substring(0, 300);

            Intent tapIntent = new Intent(this, MainActivity.class);
            tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            tapIntent.putExtra("sigre_notif_id", safeId);
            tapIntent.putExtra("sigre_notif_route", route != null ? route : "");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(this, safeId.hashCode(), tapIntent, flags);

            int smallIconRes = getResources().getIdentifier("ic_flame", "drawable", getPackageName());
            if (smallIconRes == 0) {
                smallIconRes = getApplicationInfo().icon;
            }
            Bitmap largeIcon = null;
            try {
                largeIcon = BitmapFactory.decodeResource(getResources(), getApplicationInfo().icon);
            } catch (Exception ignored) {
            }

            Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, NOTIFICATION_CHANNEL_ID)
                    : new Notification.Builder(this);
            builder.setSmallIcon(smallIconRes)
                    .setContentTitle(safeTitle)
                    .setContentText(safeBody)
                    .setStyle(new Notification.BigTextStyle().bigText(safeBody))
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                builder.setColor(0xFFE05A4F);
            }
            if (largeIcon != null) {
                builder.setLargeIcon(largeIcon);
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                builder.setPriority(Notification.PRIORITY_HIGH);
            }
            manager.notify(safeId.hashCode(), builder.build());
        } catch (Exception ignored) {
        }
    }

    private String normalizeBiometricEmail(String email) {
        return email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
    }

    private String biometricKeyAlias(String email) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(normalizeBiometricEmail(email).getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder("sigre_bio_");
        for (int i = 0; i < Math.min(12, digest.length); i++) {
            sb.append(String.format(Locale.ROOT, "%02x", digest[i]));
        }
        return sb.toString();
    }

    private boolean hasFingerprintHardware() {
        try {
            return getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean hasFrontCamera() {
        try {
            return getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_FRONT);
        } catch (Exception e) {
            return false;
        }
    }

    private boolean hasFaceHardware() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    && getPackageManager().hasSystemFeature(PackageManager.FEATURE_FACE)) {
                return true;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
                if (bm != null) {
                    boolean weakOk = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS;
                    return weakOk && (!hasFingerprintHardware() || hasFrontCamera());
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private String enrolledTypesPrefKey(String email) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(normalizeBiometricEmail(email).getBytes(StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder("enrolled_types_");
        for (int i = 0; i < Math.min(12, digest.length); i++) {
            sb.append(String.format(Locale.ROOT, "%02x", digest[i]));
        }
        return sb.toString();
    }

    private void recordEnrolledBiometricType(String email, String bioType) {
        try {
            SharedPreferences prefs = getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
            String key = enrolledTypesPrefKey(email);
            String raw = prefs.getString(key, "");
            Set<String> types = new LinkedHashSet<>();
            if (raw != null && !raw.isEmpty()) {
                for (String item : raw.split(",")) {
                    String clean = item.trim().toLowerCase(Locale.ROOT);
                    if (!clean.isEmpty()) types.add(clean);
                }
            }
            types.add((bioType == null ? "platform" : bioType).trim().toLowerCase(Locale.ROOT));
            prefs.edit().putString(key, String.join(",", types)).apply();
        } catch (Exception ignored) {
        }
    }

    private boolean hasRecordedBiometricType(String email, String bioType) {
        try {
            SharedPreferences prefs = getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
            String key = enrolledTypesPrefKey(email);
            String raw = prefs.getString(key, "");
            if (raw == null || raw.isEmpty()) return false;
            String needle = (bioType == null ? "platform" : bioType).trim().toLowerCase(Locale.ROOT);
            for (String item : raw.split(",")) {
                if (needle.equals(item.trim().toLowerCase(Locale.ROOT))) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private void clearRecordedBiometricTypes(String email) {
        try {
            SharedPreferences prefs = getSharedPreferences(BIOMETRIC_PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().remove(enrolledTypesPrefKey(email)).apply();
        } catch (Exception ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private String buildBiometricCapabilitiesJson() {
        try {
            boolean hasFp = hasFingerprintHardware();
            boolean hasFace = hasFaceHardware();
            boolean isEnrolled = false;
            boolean strongAvailable = false;
            boolean weakAvailable = false;
            String status = "no_hardware";

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
                if (bm != null) {
                    int strong = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG);
                    int weak = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK);
                    strongAvailable = strong == BiometricManager.BIOMETRIC_SUCCESS;
                    weakAvailable = weak == BiometricManager.BIOMETRIC_SUCCESS;
                    isEnrolled = strongAvailable || weakAvailable;
                    if (isEnrolled) {
                        status = "ready";
                    } else if (strong == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED
                            || weak == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
                        status = "none_enrolled";
                    } else if (strong == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE
                            || weak == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE) {
                        status = "hw_unavailable";
                    }
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
                if (bm != null) {
                    int res = bm.canAuthenticate();
                    strongAvailable = res == BiometricManager.BIOMETRIC_SUCCESS;
                    isEnrolled = strongAvailable;
                    if (isEnrolled) {
                        status = "ready";
                    } else if (res == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
                        status = "none_enrolled";
                    } else if (res == BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE) {
                        status = "hw_unavailable";
                    }
                }
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && hasFp) {
                FingerprintManager fm = (FingerprintManager) getSystemService(Context.FINGERPRINT_SERVICE);
                if (fm != null && fm.isHardwareDetected()) {
                    if (fm.hasEnrolledFingerprints()) {
                        isEnrolled = true;
                        strongAvailable = true;
                        status = "ready";
                    } else {
                        status = "none_enrolled";
                    }
                }
            }

            String mode;
            if ("no_hardware".equals(status) || (!hasFp && !hasFace && !isEnrolled)) {
                mode = "none";
            } else if (hasFp && hasFace) {
                mode = "both";
            } else if (hasFp) {
                mode = "fingerprint";
            } else if (hasFace) {
                mode = "face";
            } else if (isEnrolled) {
                mode = "platform";
            } else {
                mode = "none";
            }

            JSONObject obj = new JSONObject();
            obj.put("supported", !"none".equals(mode));
            obj.put("hasFingerprint", hasFp);
            obj.put("hasFace", hasFace);
            obj.put("mode", mode);
            obj.put("isEnrolled", isEnrolled);
            obj.put("strongAvailable", strongAvailable);
            obj.put("weakAvailable", weakAvailable);
            obj.put("status", status);
            obj.put("source", "android_native");
            return obj.toString();
        } catch (Exception e) {
            return "{\"supported\":false,\"hasFingerprint\":false,\"hasFace\":false,\"mode\":\"none\",\"isEnrolled\":false,\"status\":\"error\",\"source\":\"android_native\"}";
        }
    }

    private void deleteBiometricKey(String email) {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
            ks.load(null);
            String alias = biometricKeyAlias(email);
            if (ks.containsAlias(alias)) {
                ks.deleteEntry(alias);
            }
        } catch (Exception ignored) {
        }
    }

    private SecretKey createOrReplaceBiometricKey(String email) throws Exception {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return null;
        deleteBiometricKey(email);
        String alias = biometricKeyAlias(email);
        KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec.Builder builder = new KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
                .setBlockModes(KeyProperties.BLOCK_MODE_CBC)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_PKCS7)
                .setUserAuthenticationRequired(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            builder.setInvalidatedByBiometricEnrollment(true);
        }
        kg.init(builder.build());
        return kg.generateKey();
    }

    private SecretKey getExistingBiometricKey(String email) throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        String alias = biometricKeyAlias(email);
        if (!ks.containsAlias(alias)) return null;
        return (SecretKey) ks.getKey(alias, null);
    }

    private Cipher buildBiometricCipher(SecretKey key) throws Exception {
        Cipher cipher = Cipher.getInstance(
                KeyProperties.KEY_ALGORITHM_AES + "/" + KeyProperties.BLOCK_MODE_CBC + "/" + KeyProperties.ENCRYPTION_PADDING_PKCS7
        );
        cipher.init(Cipher.ENCRYPT_MODE, key);
        return cipher;
    }

    private void emitBiometricResult(
            String action,
            boolean ok,
            String email,
            String biometricType,
            String errorCode,
            String errorMessage
    ) {
        if (webView == null) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("action", action);
            obj.put("ok", ok);
            obj.put("email", normalizeBiometricEmail(email));
            obj.put("biometricType", biometricType == null ? "platform" : biometricType);
            obj.put("errorCode", errorCode == null ? "" : errorCode);
            obj.put("errorMessage", errorMessage == null ? "" : errorMessage);
            final String payload = obj.toString();
            runOnUiThread(() -> {
                if (webView == null) return;
                webView.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sigre-biometric-result',{detail:" + payload + "}));",
                        null
                );
            });
        } catch (Exception ignored) {
        }
    }

    private String promptLabelForType(String preferredType) {
        String p = preferredType == null ? "" : preferredType.trim().toLowerCase(Locale.ROOT);
        if ("face".equals(p)) return "Face ID";
        if ("fingerprint".equals(p)) return "Impressão digital";
        return "Biometria";
    }

    private boolean canAuthenticateWeakOrStrong() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
            if (bm == null) return false;
            return bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS
                    || bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
        }
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P;
    }

    private boolean canAuthenticateStrong() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
            return bm != null && bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
        }
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && hasFingerprintHardware();
    }

    private void enrollBiometricForUser(final String email, final String preferredType) {
        final String cleanEmail = normalizeBiometricEmail(email);
        final String bioType = (preferredType != null && !preferredType.trim().isEmpty())
                ? preferredType.trim().toLowerCase(Locale.ROOT)
                : "platform";
        final boolean isFaceRequest = "face".equals(bioType);
        if (cleanEmail.isEmpty()) {
            emitBiometricResult("enroll", false, cleanEmail, bioType, "invalid_email", "Conta inválida.");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            emitBiometricResult("enroll", false, cleanEmail, bioType, "unsupported_os", "Actualize o Android para usar biometria integrada.");
            return;
        }
        if (!canAuthenticateWeakOrStrong()) {
            emitBiometricResult("enroll", false, cleanEmail, bioType, "not_enrolled", "Nenhuma impressão digital ou Face ID configurado nas definições do telefone.");
            return;
        }
        try {
            String label = promptLabelForType(bioType);
            final boolean useStrongKeystore = !isFaceRequest && canAuthenticateStrong();
            BiometricPrompt.Builder builder = new BiometricPrompt.Builder(this)
                    .setTitle("Vincular " + label)
                    .setSubtitle("SIGRE Quêssua • " + cleanEmail)
                    .setNegativeButton("Cancelar", getMainExecutor(), (dialog, which) ->
                            emitBiometricResult("enroll", false, cleanEmail, bioType, "cancelled", "Operação cancelada."));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(
                        useStrongKeystore
                                ? BiometricManager.Authenticators.BIOMETRIC_STRONG
                                : BiometricManager.Authenticators.BIOMETRIC_WEAK
                );
            }
            BiometricPrompt prompt = builder.build();

            BiometricPrompt.AuthenticationCallback cb = new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    recordEnrolledBiometricType(cleanEmail, bioType);
                    emitBiometricResult("enroll", true, cleanEmail, bioType, "", "");
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errString) {
                    String code = (errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                            || errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED) ? "cancelled" : "auth_error";
                    emitBiometricResult("enroll", false, cleanEmail, bioType, code, errString != null ? errString.toString() : "Erro biométrico.");
                }

                @Override
                public void onAuthenticationFailed() {
                    emitBiometricResult("enroll", false, cleanEmail, bioType, "not_recognized", "Biometria não reconhecida pelo dispositivo.");
                }
            };

            if (useStrongKeystore) {
                SecretKey key = createOrReplaceBiometricKey(cleanEmail);
                if (key != null) {
                    Cipher cipher = buildBiometricCipher(key);
                    prompt.authenticate(new BiometricPrompt.CryptoObject(cipher), new CancellationSignal(), getMainExecutor(), cb);
                    return;
                }
            }
            prompt.authenticate(new CancellationSignal(), getMainExecutor(), cb);
        } catch (Exception e) {
            deleteBiometricKey(cleanEmail);
            emitBiometricResult("enroll", false, cleanEmail, bioType, "keystore_error", "Não foi possível activar a biometria neste dispositivo.");
        }
    }

    private void authenticateBiometricForUser(final String email, final String preferredType) {
        final String cleanEmail = normalizeBiometricEmail(email);
        final String bioType = (preferredType != null && !preferredType.trim().isEmpty())
                ? preferredType.trim().toLowerCase(Locale.ROOT)
                : "platform";
        final boolean isFaceRequest = "face".equals(bioType);
        if (cleanEmail.isEmpty()) {
            emitBiometricResult("authenticate", false, cleanEmail, bioType, "invalid_email", "Conta inválida.");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            emitBiometricResult("authenticate", false, cleanEmail, bioType, "unsupported_os", "Biometria indisponível nesta versão do Android.");
            return;
        }
        if (!canAuthenticateWeakOrStrong()) {
            emitBiometricResult("authenticate", false, cleanEmail, bioType, "not_available", "Biometria indisponível neste dispositivo.");
            return;
        }
        try {
            final boolean useStrongKeystore = !isFaceRequest && canAuthenticateStrong();
            String label = promptLabelForType(bioType);
            BiometricPrompt.Builder builder = new BiometricPrompt.Builder(this)
                    .setTitle("Entrar com " + label)
                    .setSubtitle("SIGRE Quêssua • " + cleanEmail)
                    .setNegativeButton("Usar palavra-passe", getMainExecutor(), (dialog, which) ->
                            emitBiometricResult("authenticate", false, cleanEmail, bioType, "cancelled", "Operação cancelada."));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                builder.setAllowedAuthenticators(
                        useStrongKeystore
                                ? BiometricManager.Authenticators.BIOMETRIC_STRONG
                                : BiometricManager.Authenticators.BIOMETRIC_WEAK
                );
            }
            BiometricPrompt prompt = builder.build();

            BiometricPrompt.AuthenticationCallback cb = new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                    emitBiometricResult("authenticate", true, cleanEmail, bioType, "", "");
                }

                @Override
                public void onAuthenticationError(int errorCode, CharSequence errString) {
                    String code = (errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED
                            || errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED) ? "cancelled" : "auth_error";
                    emitBiometricResult("authenticate", false, cleanEmail, bioType, code, errString != null ? errString.toString() : "Erro biométrico.");
                }

                @Override
                public void onAuthenticationFailed() {
                    emitBiometricResult("authenticate", false, cleanEmail, bioType, "not_recognized", "A biometria apresentada não corresponde à registada neste telefone.");
                }
            };

            if (useStrongKeystore) {
                SecretKey key = getExistingBiometricKey(cleanEmail);
                if (key == null) {
                    emitBiometricResult(
                            "authenticate",
                            false,
                            cleanEmail,
                            bioType,
                            "key_missing",
                            "Inicie sessão com palavra-passe para voltar a vincular a biometria."
                    );
                    return;
                }
                Cipher cipher = buildBiometricCipher(key);
                prompt.authenticate(new BiometricPrompt.CryptoObject(cipher), new CancellationSignal(), getMainExecutor(), cb);
            } else {
                boolean hasBinding = hasRecordedBiometricType(cleanEmail, bioType) || getExistingBiometricKey(cleanEmail) != null;
                if (!hasBinding) {
                    emitBiometricResult(
                            "authenticate",
                            false,
                            cleanEmail,
                            bioType,
                            "key_missing",
                            "Inicie sessão com palavra-passe para voltar a vincular o Face ID."
                    );
                    return;
                }
                prompt.authenticate(new CancellationSignal(), getMainExecutor(), cb);
            }
        } catch (KeyPermanentlyInvalidatedException e) {
            deleteBiometricKey(cleanEmail);
            emitBiometricResult(
                    "authenticate",
                    false,
                    cleanEmail,
                    bioType,
                    "key_invalidated",
                    "Foi registada uma nova impressão digital ou Face ID no telefone. Por segurança, entre com a palavra-passe e volte a vincular."
            );
        } catch (Exception e) {
            emitBiometricResult("authenticate", false, cleanEmail, bioType, "keystore_error", "Não foi possível validar a biometria guardada no sistema.");
        }
    }

    private void openSystemAppSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            Toast.makeText(MainActivity.this, "Não foi possível abrir as definições do telefone.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERMISSIONS_REQ_CODE) {
            permissionRequestInFlight = false;
            flushPendingWebPermissionRequest();
            flushPendingGeolocationRequest();
            notifyWebPermissionsUpdated();
        }
    }

    private boolean hasBundledApp() {
        try (InputStream is = getAssets().open("www/index.html")) {
            return is != null;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isLivePortalHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return LOCAL_ASSET_HOST.equals(h)
                || LIVE_HOST.equals(h)
                || LIVE_WWW_HOST.equals(h);
    }

    private boolean handleNavigationUri(Uri uri) {
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";

        // Stay inside native app WebView for bundled assets, live SIGRE portal, and Google/Firebase OAuth flows
        if ("https".equals(scheme) && (isLivePortalHost(host)
                || host.endsWith(".firebaseapp.com")
                || host.equals("accounts.google.com")
                || host.equals("apis.google.com")
                || host.equals("oauth2.googleapis.com"))) {
            return false;
        }

        // Open WhatsApp, Phone, Email, SMS, PDF links, and external websites in native Android apps
        openExternalUri(uri);
        return true;
    }

    private void openExternalUri(Uri uri) {
        if (uri == null) return;
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        try {
            Intent intent;
            if ("tel".equals(scheme)) {
                intent = new Intent(Intent.ACTION_DIAL, uri);
            } else if ("mailto".equals(scheme) || "sms".equals(scheme) || "smsto".equals(scheme)) {
                intent = new Intent(Intent.ACTION_SENDTO, uri);
            } else if ("intent".equals(scheme)) {
                intent = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME);
            } else if ("http".equals(scheme) || "https".equals(scheme) || "whatsapp".equals(scheme)) {
                intent = new Intent(Intent.ACTION_VIEW, uri);
            } else {
                return;
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (Exception e) {
            // Fallback for mailto/sms via ACTION_VIEW if SENDTO handler is missing
            try {
                Intent fallback = new Intent(Intent.ACTION_VIEW, uri);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(fallback);
            } catch (Exception ignored) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this, "Nenhuma aplicação encontrada para abrir esta ação.", Toast.LENGTH_SHORT).show());
            }
        }
    }

    private boolean isNetworkOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            Network active = cm.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            return caps != null && (
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                            || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                            || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
            );
        } catch (Exception e) {
            return true;
        }
    }

    private boolean isLivePortalReachable() {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(VERSION_CHECK_URL + "?t=" + System.currentTimeMillis());
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(3500);
            conn.setReadTimeout(3500);
            conn.setUseCaches(false);
            int code = conn.getResponseCode();
            String ct = conn.getContentType() != null ? conn.getContentType().toLowerCase(Locale.ROOT) : "";
            return code == HttpURLConnection.HTTP_OK && (ct.contains("json") || ct.contains("text"));
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void probeLivePortalAndLoad() {
        probeExecutor.execute(() -> {
            final boolean online = isLivePortalReachable();
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || webView == null) return;
                if (online) {
                    showingOffline = false;
                    webView.loadUrl(LIVE_PORTAL_ENTRY_URL);
                } else if (hasBundledApp()) {
                    showingOffline = false;
                    webView.loadUrl(LOCAL_ENTRY_URL);
                } else {
                    showingOffline = true;
                    webView.loadUrl(OFFLINE_URL);
                }
            });
        });
    }

    private void registerNetworkReconnectObserver() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    runOnUiThread(() -> {
                        if (webView == null) return;
                        if (showingOffline) {
                            probeLivePortalAndLoad();
                        } else {
                            String cur = webView.getUrl() != null ? webView.getUrl() : "";
                            if (cur.startsWith("https://" + LOCAL_ASSET_HOST)
                                    || cur.startsWith("https://" + LIVE_HOST)
                                    || cur.startsWith("https://" + LIVE_WWW_HOST)) {
                                webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('sigre-network-reconnected'));", null);
                            }
                        }
                    });
                }
            };
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
        }
    }

    private WebResourceResponse openLocalAsset(String relativePath) {
        try {
            InputStream stream = getAssets().open(relativePath);
            String lower = relativePath.toLowerCase(Locale.ROOT);
            String mime;
            if (lower.endsWith(".html") || lower.endsWith(".htm")) mime = "text/html";
            else if (lower.endsWith(".js") || lower.endsWith(".mjs")) mime = "text/javascript";
            else if (lower.endsWith(".css")) mime = "text/css";
            else if (lower.endsWith(".json")) mime = "application/json";
            else if (lower.endsWith(".svg")) mime = "image/svg+xml";
            else if (lower.endsWith(".png")) mime = "image/png";
            else if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) mime = "image/jpeg";
            else if (lower.endsWith(".webp")) mime = "image/webp";
            else if (lower.endsWith(".ico")) mime = "image/x-icon";
            else if (lower.endsWith(".woff2")) mime = "font/woff2";
            else if (lower.endsWith(".woff")) mime = "font/woff";
            else if (lower.endsWith(".ttf")) mime = "font/ttf";
            else if (lower.endsWith(".pdf")) mime = "application/pdf";
            else mime = "application/octet-stream";

            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", lower.endsWith(".html") ? "no-cache" : "public, max-age=31536000");
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, stream);
        } catch (Exception e) {
            return null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ_CODE) {
            if (filePathCallback != null) {
                Uri[] results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        try {
            if (networkCallback != null) {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
                if (cm != null) cm.unregisterNetworkCallback(networkCallback);
                networkCallback = null;
            }
        } catch (Exception ignored) {
        }
        if (pendingWebPermissionRequest != null) {
            pendingWebPermissionRequest.deny();
            pendingWebPermissionRequest = null;
        }
        pendingGeolocationCallback = null;
        pendingGeolocationOrigin = null;
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("SigreNative");
            webView.removeJavascriptInterface("AndroidInterface");
            webView.setWebChromeClient(null);
            webView.destroy();
            webView = null;
        }
        probeExecutor.shutdownNow();
        super.onDestroy();
    }

    private boolean saveBase64Document(String filename, String base64Payload, String mimeType) {
        try {
            String cleanBase64 = base64Payload != null ? base64Payload.trim() : "";
            int commaIdx = cleanBase64.indexOf(',');
            if (commaIdx >= 0 && cleanBase64.substring(0, commaIdx).toLowerCase(Locale.ROOT).contains("base64")) {
                cleanBase64 = cleanBase64.substring(commaIdx + 1);
            }
            byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
            if (bytes == null || bytes.length == 0) return false;

            String safeName = (filename == null ? "documento-sigre.pdf" : filename)
                    .replaceAll("[^a-zA-Z0-9._\\-\\s()]", "_")
                    .trim();
            if (safeName.isEmpty()) safeName = "documento-sigre.pdf";
            String safeMime = (mimeType == null || mimeType.trim().isEmpty())
                    ? "application/octet-stream"
                    : mimeType.trim();

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, safeMime);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/SIGRE");
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return false;
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) return false;
                    out.write(bytes);
                    out.flush();
                }
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "SIGRE");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
            }
            final String label = safeName;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, "Guardado em Transferências/SIGRE: " + label, Toast.LENGTH_LONG).show());
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private final class SigreNativeBridge {
        @JavascriptInterface
        public String getPlatform() {
            return "apk";
        }

        @JavascriptInterface
        public String getAppVersion() {
            return "2.4.0";
        }

        @JavascriptInterface
        public String getPublisher() {
            return "Sigre Tech";
        }

        @JavascriptInterface
        public boolean isNativeShell() {
            return true;
        }

        @JavascriptInterface
        public boolean isStandalone() {
            return true;
        }

        @JavascriptInterface
        public boolean isStandaloneBundle() {
            return true;
        }

        @JavascriptInterface
        public void openExternalUrl(final String url) {
            if (url == null || url.trim().isEmpty()) return;
            runOnUiThread(() -> openExternalUri(Uri.parse(url.trim())));
        }

        @JavascriptInterface
        public void showToast(final String message) {
            if (message == null || message.trim().isEmpty()) return;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message.trim(), Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void reloadApp() {
            probeLivePortalAndLoad();
        }

        @JavascriptInterface
        public void promoteToLivePortal() {
            probeLivePortalAndLoad();
        }

        @JavascriptInterface
        public boolean saveBase64File(String firstArg, String secondArg, String mimeType) {
            // Auto-detect argument order: (base64Data, fileName) OR (fileName, base64Data)
            String a = firstArg != null ? firstArg : "";
            String b = secondArg != null ? secondArg : "";
            boolean firstLooksLikeFilename = a.length() <= 160 && !a.startsWith("data:") && a.contains(".") && b.length() > a.length();
            if (firstLooksLikeFilename) {
                return saveBase64Document(a, b, mimeType);
            }
            return saveBase64Document(b, a, mimeType);
        }

        @JavascriptInterface
        public void printCurrentPage(final String jobName) {
            runOnUiThread(() -> {
                if (webView == null) return;
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (pm == null) return;
                String title = (jobName != null && !jobName.trim().isEmpty()) ? jobName.trim() : "SIGRE Quêssua";
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(title);
                pm.print(title, adapter, new PrintAttributes.Builder()
                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                        .build());
            });
        }

        @JavascriptInterface
        public String getPermissionStatus() {
            return buildPermissionStatusJson();
        }

        @JavascriptInterface
        public void requestAllPermissions() {
            runOnUiThread(() -> launchNativePermissionPrompt(getMissingRuntimePermissions()));
        }

        @JavascriptInterface
        public void requestPermission(final String permissionKey) {
            runOnUiThread(() -> {
                List<String> target = getPermissionsForKey(permissionKey);
                if (target.isEmpty()) {
                    notifyWebPermissionsUpdated();
                } else {
                    launchNativePermissionPrompt(target);
                }
            });
        }

        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> openSystemAppSettings());
        }

        @JavascriptInterface
        public void showSystemNotification(final String id, final String title, final String body, final String route) {
            runOnUiThread(() -> showNativeNotification(id, title, body, route != null ? route : ""));
        }

        @JavascriptInterface
        public String getBiometricCapabilities() {
            return buildBiometricCapabilitiesJson();
        }

        @JavascriptInterface
        public void enrollBiometric(final String email, final String preferredType) {
            runOnUiThread(() -> enrollBiometricForUser(email, preferredType));
        }

        @JavascriptInterface
        public void authenticateBiometric(final String email, final String preferredType) {
            runOnUiThread(() -> authenticateBiometricForUser(email, preferredType));
        }

        @JavascriptInterface
        public void removeBiometric(final String email) {
            runOnUiThread(() -> {
                deleteBiometricKey(email);
                clearRecordedBiometricTypes(email);
            });
        }
    }
}

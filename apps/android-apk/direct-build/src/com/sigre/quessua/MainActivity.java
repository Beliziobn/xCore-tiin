package com.sigre.quessua;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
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

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String LIVE_HOST = "sigredmedoquessua.com";
    private static final String LIVE_WWW_HOST = "www.sigredmedoquessua.com";
    private static final String LIVE_ENTRY_URL = "https://" + LIVE_HOST + "/?platform=apk";
    private static final String LOCAL_ASSET_HOST = "appassets.androidplatform.net";
    private static final String OFFLINE_URL = "https://" + LOCAL_ASSET_HOST + "/offline.html";
    private static final int FILE_CHOOSER_REQ_CODE = 4201;

    private static final String NATIVE_INJECT_JS =
            "(function(){"
            + "try{"
            + "window.__SIGRE_NATIVE__='android';"
            + "window.__SIGRE_STANDALONE_PLATFORM__='apk';"
            + "if(!document.getElementById('sigre-native-hide-preview')){"
            + "var st=document.createElement('style');"
            + "st.id='sigre-native-hide-preview';"
            + "st.textContent='#preview-env-switcher,#preview-env-switcher-expand,#navbar-admin-aplicativos-btn,#rail-admin-aplicativos,#m-admin-aplicativos{display:none!important;}';"
            + "(document.head||document.documentElement).appendChild(st);"
            + "}"
            + "if(!window.__SIGRE_ANDROID_HOOKS__){"
            + "window.__SIGRE_ANDROID_HOOKS__=true;"
            + "var isExtContact=function(href){"
            + "if(!href)return false;"
            + "var l=String(href).trim().toLowerCase();"
            + "if(l.indexOf('mailto:')===0||l.indexOf('tel:')===0||l.indexOf('sms:')===0||l.indexOf('smsto:')===0||l.indexOf('whatsapp:')===0)return true;"
            + "if(l.indexOf('https://wa.me/')===0||l.indexOf('http://wa.me/')===0||l.indexOf('https://api.whatsapp.com/')===0||l.indexOf('https://web.whatsapp.com/')===0)return true;"
            + "return false;"
            + "};"
            + "var origOpen=window.open;"
            + "window.open=function(u,t,f){"
            + "if(typeof u==='string'&&u.trim()){"
            + "var s=u.trim();"
            + "if(isExtContact(s)||(/^https?:\\/\\//i.test(s)&&s.toLowerCase().indexOf('sigredmedoquessua.com')===-1)){"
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
            + "var isOtherHost=/^https?:\\/\\//i.test(href)&&href.toLowerCase().indexOf('sigredmedoquessua.com')===-1;"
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
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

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
                    if (p == null || p.isEmpty() || "/".equals(p)) p = "/offline.html";
                    String rel = p.startsWith("/") ? p.substring(1) : p;
                    if (!rel.contains("..")) {
                        return openLocalAsset(rel);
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
                if (url != null && url.contains(LIVE_HOST)) {
                    showingOffline = false;
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    Uri u = request.getUrl();
                    if (u != null && (LIVE_HOST.equalsIgnoreCase(u.getHost()) || LIVE_WWW_HOST.equalsIgnoreCase(u.getHost()))) {
                        showingOffline = true;
                        view.loadUrl(OFFLINE_URL);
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

        if (isNetworkOnline()) {
            webView.loadUrl(LIVE_ENTRY_URL);
        } else {
            showingOffline = true;
            webView.loadUrl(OFFLINE_URL);
        }
    }

    private boolean isLivePortalHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.ROOT);
        return LIVE_HOST.equals(h) || LIVE_WWW_HOST.equals(h) || LOCAL_ASSET_HOST.equals(h);
    }

    private boolean handleNavigationUri(Uri uri) {
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "";
        String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";

        // Stay inside native WebView for the live SIGRE portal and Google/Firebase OAuth flows
        if ("https".equals(scheme) && (isLivePortalHost(host) || host.endsWith(".firebaseapp.com") || host.equals("accounts.google.com"))) {
            return false;
        }

        // Open WhatsApp, Phone, Email, SMS, and external websites in their real native Android apps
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

    private void registerNetworkReconnectObserver() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    if (showingOffline && webView != null) {
                        runOnUiThread(() -> {
                            showingOffline = false;
                            if (webView != null) {
                                webView.loadUrl(LIVE_ENTRY_URL);
                            }
                        });
                    }
                }
            };
            cm.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
        }
    }

    private WebResourceResponse openLocalAsset(String relativePath) {
        try {
            InputStream stream = getAssets().open(relativePath);
            String mime = relativePath.endsWith(".html") ? "text/html"
                    : relativePath.endsWith(".png") ? "image/png"
                    : relativePath.endsWith(".svg") ? "image/svg+xml"
                    : "application/octet-stream";
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, stream);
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
        if (webView != null) {
            webView.stopLoading();
            webView.removeJavascriptInterface("SigreNative");
            webView.removeJavascriptInterface("AndroidInterface");
            webView.setWebChromeClient(null);
            webView.destroy();
            webView = null;
        }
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
            return false;
        }

        @JavascriptInterface
        public boolean isStandaloneBundle() {
            return false;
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
            runOnUiThread(() -> {
                if (webView != null) {
                    showingOffline = false;
                    webView.loadUrl(LIVE_ENTRY_URL);
                }
            });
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
    }
}

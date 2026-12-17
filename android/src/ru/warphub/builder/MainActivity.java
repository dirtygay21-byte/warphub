package ru.warphub.builder;

import android.app.Activity;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.res.AssetManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://warphub.ru";
    private static final String HOME = ORIGIN + "/offline/android.html";
    private WebView web;
    private ValueCallback<Uri[]> picker;

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        return "application/octet-stream";
    }

    private final class LocalClient extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (!"https".equals(uri.getScheme()) || !"warphub.ru".equals(uri.getEncodedAuthority())) return blocked();
            String path = uri.getPath();
            if (path == null || path.contains("..") || path.contains("\\") || path.contains("\0")) return blocked();
            if (!req.isForMainFrame() && "POST".equals(req.getMethod()) &&
                    path.matches("/api/warcry-offline/(redeem|sync|catalog)")) return null;
            if (!"GET".equals(req.getMethod()) ||
                !(path.startsWith("/assets/") || path.startsWith("/roster-maps/") || path.startsWith("/offline/"))) return blocked();
            if (req.isForMainFrame() && !HOME.equals(uri.toString())) return blocked();
            try {
                Map<String,String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
                    "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'");
                return new WebResourceResponse(mime(path), null, 200, "OK", headers,
                    getAssets().open("www" + path, AssetManager.ACCESS_STREAMING));
            } catch (IOException e) { return blocked(); }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            Uri uri = req.getUrl();
            if (HOME.equals(uri.toString())) return false;
            if (req.isForMainFrame() && "https".equals(uri.getScheme()) && uri.getHost()!=null) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "Нет браузера", Toast.LENGTH_SHORT).show(); }
            }
            return true;
        }
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        android.widget.FrameLayout frame = new android.widget.FrameLayout(this);
        frame.addView(web);
        web.setBackgroundColor(0xff111110);
        if (Build.VERSION.SDK_INT >= 35) {
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(edges.left,edges.top,edges.right,edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    WebChromeClient.FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")
                        .addCategory(Intent.CATEGORY_OPENABLE), 1);
                } catch (ActivityNotFoundException e) { picker = null; callback.onReceiveValue(null); }
                return true;
            }
        });
        web.loadUrl(HOME);
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
        super.onActivityResult(requestCode,resultCode,data);
        if (requestCode != 1 || picker == null) return;
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        Uri[] selected = null;
        if (uri != null && "content".equals(uri.getScheme())) {
            try {
                String type = getContentResolver().getType(uri);
                if (type != null && type.startsWith("image/")) selected = new Uri[]{uri};
            } catch (SecurityException ignored) {}
        }
        picker.onReceiveValue(selected);
        picker = null;
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.dispatchEvent(new Event('warp-back',{cancelable:true}))", result -> {
            if (!"false".equals(result)) moveTaskToBack(true);
        });
    }
    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}

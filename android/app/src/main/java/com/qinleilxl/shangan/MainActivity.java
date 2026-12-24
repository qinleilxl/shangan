package com.qinleilxl.shangan;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.TextView;
import java.io.IOException;

/** The app document and its assets are packaged locally. Only data, figures and login
 * use the configured HTTPS service, in WebView's own cookie and storage partition. */
public final class MainActivity extends Activity {
    private TabletView tablet;
    private android.widget.FrameLayout frame;
    private String origin;
    private ValueCallback<Uri[]> selection;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        origin = getString(R.string.origin);
        if (!origin.matches("https://[a-zA-Z0-9.-]+(:[0-9]+)?")) {
            throw new IllegalArgumentException("Expected an HTTPS origin");
        }
        if (WebView.getCurrentWebViewPackage() == null) {
            TextView note = new TextView(this);
            note.setText("请在系统设置中启用或更新 Android 系统 WebView，然后重新打开上岸手记。");
            note.setGravity(android.view.Gravity.CENTER);
            note.setTextSize(18);
            setContentView(note);
            return;
        }
        tablet = new TabletView(this);
        WebSettings settings = tablet.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setTextZoom(100);
        tablet.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                Uri page = Uri.parse(view.getUrl());
                if (!local(page) || !"/".equals(page.getPath()) || selection != null) return false;
                Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(open, 41);
                    selection = callback;
                    return true;
                } catch (android.content.ActivityNotFoundException missing) { return false; }
            }
        });
        tablet.setWebViewClient(new Client());
        tablet.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // Keep WebView coordinates relative to its visible content, including in split view.
        frame = new android.widget.FrameLayout(this);
        frame.addView(tablet);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                view.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        setDarkBars(systemDark());
        tablet.loadUrl(origin + "/");
    }

    // The Activity handles uiMode without recreating a live exam. A light-themed
    // WebView can report prefers-color-scheme: light even on a dark device.
    boolean systemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (tablet != null) tablet.sendSystemTheme();
    }

    void setDarkBars(boolean dark) {
        int color = dark ? 0xff151c28 : 0xfffffef9;
        // The frame also paints behind transparent system bars on Android 15+.
        frame.setBackgroundColor(color);
        tablet.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(color);
            getWindow().setNavigationBarColor(color);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            int flags = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) bars.setSystemBarsAppearance(dark ? 0 : flags, flags);
        } else {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View decor = getWindow().getDecorView();
            decor.setSystemUiVisibility((decor.getSystemUiVisibility() & ~flags) | (dark ? 0 : flags));
        }
    }

    private boolean local(Uri u) {
        return "https".equals(u.getScheme()) && origin.equals("https://" + u.getEncodedAuthority());
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != 41 || selection == null) return;
        Uri item = result == RESULT_OK && data != null ? data.getData() : null;
        ValueCallback<Uri[]> callback = selection;
        selection = null;
        callback.onReceiveValue(item != null && "content".equals(item.getScheme()) ? new Uri[]{item} : null);
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest r) {
            return !"https".equals(r.getUrl().getScheme());
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest r) {
            Uri uri = r.getUrl();
            if (!local(uri) || !"GET".equals(r.getMethod())) return null;
            String path = uri.getEncodedPath();
            if ("/".equals(path) && r.isForMainFrame()) path = "/index.html";
            else if (path == null || !path.matches("/(pad\\.(js|css)|chongqing\\.webp|icons/[A-Za-z0-9_-]+\\.(svg|png))")) {
                return null;
            }
            String type = path.endsWith(".js") ? "application/javascript"
                    : path.endsWith(".html") ? "text/html" : path.endsWith(".css") ? "text/css"
                    : path.endsWith(".webp") ? "image/webp" : path.endsWith(".svg") ? "image/svg+xml" : "image/png";
            try {
                return new WebResourceResponse(type, type.startsWith("image/") ? null : "UTF-8",
                        200, "OK", java.util.Collections.singletonMap("Cache-Control", "no-store"),
                        getAssets().open(path.substring(1)));
            } catch (IOException missing) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Missing asset", null, null);
            }
        }

        @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
            tablet.disconnect();
        }

        @Override public void onPageFinished(WebView view, String url) {
            Uri uri = Uri.parse(url);
            // A redirect from sign-in need not pass through shouldInterceptRequest.
            // Start a fresh main-frame request to reattach the local client.
            if (local(uri) && "/ipad-connect".equals(uri.getPath()) && url.equals(view.getUrl())) {
                view.loadUrl(origin + "/");
                return;
            }
            if (local(uri) && "/".equals(uri.getPath()) && url.equals(view.getUrl())) {
                tablet.connect(Uri.parse(origin));
                view.clearHistory();
            }
        }
    }

    @Override public void onBackPressed() {
        if (tablet == null) { finish(); return; }
        if (tablet.send("back")) return;
        if (tablet.canGoBack()) tablet.goBack();
        else tablet.loadUrl(origin + "/");
    }

    @Override protected void onPause() {
        if (tablet != null) {
            tablet.send("pause");
            CookieManager.getInstance().flush();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (tablet != null) tablet.send("resume");
    }

    @Override protected void onDestroy() {
        if (tablet != null) {
            tablet.disconnect();
            tablet.destroy();
        }
        super.onDestroy();
    }
}

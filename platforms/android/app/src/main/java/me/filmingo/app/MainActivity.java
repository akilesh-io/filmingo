package me.filmingo.app;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * Filmingo for Android phones, tablets and Android TV: the Filmingo site (FILMINGO_URL, set
 * at build time) in a full-screen WebView.
 *
 * - The remote's Back key goes to the site first (as Escape, which the site treats as Back).
 *   Only when the site has nothing to go back from (the home screen) does the app close.
 * - On a TV the user agent says "Android TV", so the site uses its TV layout and starts in
 *   remote mode.
 * - Other websites can't take over the app: a page from another site is not opened. Embedded
 *   players (iframes) still load.
 */
public class MainActivity extends Activity {

    private static final String TV_USER_AGENT_MARK = " Android TV";
    private static final String APP_USER_AGENT_MARK = " FilmingoApp/" + BuildConfig.VERSION_NAME;

    // Sends the site an Escape key press. Answers "home" when the site was already on its
    // home screen with nothing open (nothing to go back to), so the app can close. Checked
    // before the key is sent: going back to home happens during the key press.
    private static final String SEND_BACK_TO_SITE =
            "(function () {"
                    + "  var target = document.activeElement || document.body;"
                    + "  var typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');"
                    + "  var wasOnHome = location.pathname === '/' && location.search === '' && !typing;"
                    + "  var event = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });"
                    + "  target.dispatchEvent(event);"
                    + "  return wasOnHome ? 'home' : 'handled';"
                    + "})()";

    private FrameLayout root;
    private WebView webView;
    private View fullScreenView;
    private WebChromeClient.CustomViewCallback fullScreenCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0C111B"));
        webView = createWebView();
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else if (BuildConfig.FILMINGO_URL.isEmpty()) {
            showMessage("This build has no site address.", "Build it with bin/build-android, which sets FILMINGO_URL.", false);
        } else {
            webView.loadUrl(BuildConfig.FILMINGO_URL);
        }
    }

    private WebView createWebView() {
        WebView view = new WebView(this);
        view.setBackgroundColor(Color.parseColor("#0C111B"));

        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // the site keeps its settings in localStorage
        settings.setMediaPlaybackRequiresUserGesture(false); // videos start without a tap
        settings.setSupportMultipleWindows(false); // no pop-ups
        String userAgent = settings.getUserAgentString() + APP_USER_AGENT_MARK;
        if (isTv()) {
            userAgent += TV_USER_AGENT_MARK;
        }
        settings.setUserAgentString(userAgent);

        view.setWebViewClient(new SiteOnlyClient());
        view.setWebChromeClient(new FullScreenClient());
        view.setFocusable(true);
        view.requestFocus();
        return view;
    }

    private boolean isTv() {
        UiModeManager uiMode = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        return uiMode != null && uiMode.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    // --- Back -------------------------------------------------------------------------------

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) {
            return super.dispatchKeyEvent(event);
        }
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            goBack();
        }
        return true;
    }

    private void goBack() {
        if (fullScreenView != null) {
            fullScreenCallback.onCustomViewHidden();
            return;
        }
        String current = webView.getUrl();
        if (current == null || !isSameSite(Uri.parse(current))) {
            finish(); // a message page (the site couldn't load): nothing to go back to
            return;
        }
        webView.evaluateJavascript(SEND_BACK_TO_SITE, result -> {
            if ("\"home\"".equals(result)) {
                finish();
            }
        });
    }

    // --- Staying on the site ------------------------------------------------------------------

    private class SiteOnlyClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) {
                return false;
            }
            // true = don't open it: the page belongs to another site.
            return !isSameSite(request.getUrl());
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                showMessage("Can't reach Filmingo.", BuildConfig.FILMINGO_URL + " isn't answering (" + error.getDescription() + ").", true);
            }
        }
    }

    private boolean isSameSite(Uri url) {
        Uri site = Uri.parse(BuildConfig.FILMINGO_URL);
        return site.getHost() != null && site.getHost().equals(url.getHost()) && site.getPort() == url.getPort();
    }

    private void showMessage(String title, String detail, boolean canRetry) {
        String retry = canRetry
                ? "<button autofocus onclick=\"location.href='" + BuildConfig.FILMINGO_URL + "'\">Try again</button>"
                : "";
        String page = "<!doctype html><html><head><meta name='viewport' content='width=device-width, initial-scale=1'>"
                + "<style>body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;"
                + "gap:16px;padding:32px;box-sizing:border-box;background:#0C111B;color:#fff;font-family:sans-serif;text-align:center}"
                + "h1{font-size:28px;margin:0}p{color:#8c95a8;margin:0}"
                + "button{margin-top:16px;padding:12px 28px;border:0;border-radius:4px;background:#1F80E0;color:#fff;"
                + "font-size:16px;font-weight:600;text-transform:uppercase}button:focus{outline:3px solid #fff;outline-offset:3px}</style>"
                + "</head><body><h1>" + title + "</h1><p>" + detail + "</p>" + retry + "</body></html>";
        webView.loadDataWithBaseURL(null, page, "text/html", "utf-8", null);
    }

    // --- Full screen (the player's full-screen button) ------------------------------------------

    private class FullScreenClient extends WebChromeClient {
        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullScreenView != null) {
                callback.onCustomViewHidden();
                return;
            }
            fullScreenView = view;
            fullScreenCallback = callback;
            root.addView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            hideSystemBars(true);
        }

        @Override
        public void onHideCustomView() {
            if (fullScreenView == null) {
                return;
            }
            root.removeView(fullScreenView);
            fullScreenView = null;
            fullScreenCallback = null;
            hideSystemBars(false);
        }
    }

    @SuppressWarnings("deprecation") // the flags work on every Android version this app supports
    private void hideSystemBars(boolean hide) {
        int flags = hide
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE;
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    // --- Lifecycle ------------------------------------------------------------------------------

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        webView.onPause(); // pauses video and timers while the app isn't showing
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }
}

package com.legendremake.plus;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * Abre o site do jogo no modo "moldura" (o mesmo do launcher do PC: abas com o jogo em iframe) e injeta o painel.
 * Modo bolsa: tela preta com brilho mínimo + serviço em primeiro plano + wake lock, para o jogo continuar rodando.
 */
public class MainActivity extends Activity {
    static final String SITE = "https://servidor.legendremake.com/h5/?moldura=1";
    WebView web;
    FrameLayout raiz;
    View bolsa;
    Atualizador atualizador;
    boolean emBolsa = false;
    final Handler ui = new Handler(Looper.getMainLooper());

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        esconderBarras();
        atualizador = new Atualizador(this);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(raiz);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " LegendRemakePlus/" + BuildConfig.VERSION_NAME);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(new Ponte(this), "LRAndroid");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                // só o site do jogo abre aqui; o resto (GitHub, Discord) vai para o navegador
                if (url.startsWith("https://servidor.legendremake.com/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url))); } catch (Exception ignored) {}
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) { injetar(); }
        });
        web.loadUrl(SITE);
        atualizador.verificar(null);
    }

    /** Injeta a ponte (window.lrApp) e o painel só na página da moldura, como o preload do PC. */
    void injetar() {
        String codigo = atualizador.painel();
        String js = "(function(){if(!/moldura/.test(document.documentElement.className||''))return;if(window.__lrPainelAndroid)return;window.__lrPainelAndroid=1;"
            + "var A=window.LRAndroid;window.lrApp={versao:'v'+A.versao(),android:true,"
            + "atualizacao:function(){try{return JSON.parse(A.atualizacao())}catch(e){return null}},"
            + "autoAtualizar:function(on){return Promise.resolve(A.autoAtualizar(!!on))},"
            + "baixarLauncher:function(){return Promise.resolve(A.baixarApp())},"
            + "recarregar:function(){return Promise.resolve(A.recarregar())},"
            + "temas:function(){return {}},salvarTema:function(){return Promise.resolve(false)},removerTema:function(){return Promise.resolve(false)},abrirPastaTemas:function(){return Promise.resolve(false)},"
            + "registrarStatus:function(){},abrirPastaStatus:function(){return Promise.resolve(false)},"
            + "modoBolsa:function(on){A.modoBolsa(!!on)}};"
            + "setTimeout(function(){try{(0,eval)(A.painel())}catch(e){console.error('[Legend Remake Plus] painel',e)}},300);})();";
        web.evaluateJavascript(js, null);
    }

    void esconderBarras() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    // ---------- modo bolsa ----------
    @SuppressLint("ClickableViewAccessibility")
    void modoBolsa(boolean on) {
        if (on == emBolsa) return;
        emBolsa = on;
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (on) {
            Intent it = new Intent(this, BolsaService.class);
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(it); else startService(it);
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            lp.screenBrightness = 0.01f; getWindow().setAttributes(lp);
            TextView t = new TextView(this);
            t.setText("Modo bolsa ligado\n\nO jogo continua rodando.\nSegure o dedo na tela por 2 segundos para sair.");
            t.setTextColor(Color.rgb(70, 70, 70)); t.setTextSize(14); t.setGravity(Gravity.CENTER);
            t.setBackgroundColor(Color.BLACK);
            final long[] desde = {0};
            t.setOnTouchListener((v, e) -> {
                if (e.getAction() == MotionEvent.ACTION_DOWN) { desde[0] = System.currentTimeMillis(); ui.postDelayed(sairSeSegurou, 2000); }
                else if (e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_CANCEL) ui.removeCallbacks(sairSeSegurou);
                return true;   // engole todos os toques (no bolso não clica no jogo)
            });
            bolsa = t;
            raiz.addView(bolsa, new FrameLayout.LayoutParams(-1, -1));
        } else {
            stopService(new Intent(this, BolsaService.class));
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            lp.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE; getWindow().setAttributes(lp);
            if (bolsa != null) { raiz.removeView(bolsa); bolsa = null; }
            web.evaluateJavascript("window.__lrBolsaSaiu&&window.__lrBolsaSaiu()", null);
        }
    }
    final Runnable sairSeSegurou = () -> modoBolsa(false);

    // o jogo não pausa quando o app vai para o fundo: não chamamos web.onPause()/pauseTimers()
    @Override protected void onPause() { super.onPause(); }
    @Override protected void onResume() { super.onResume(); esconderBarras(); web.onResume(); web.resumeTimers(); }
    @Override public void onBackPressed() { if (emBolsa) return; if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
    @Override protected void onDestroy() { stopService(new Intent(this, BolsaService.class)); web.destroy(); super.onDestroy(); }
}

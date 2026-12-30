package com.legendremake.plus;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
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
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Abre o site do jogo no modo "moldura" (o mesmo do launcher do PC: abas com o jogo em iframe) e injeta o painel.
 * Modo bolsa: tela preta com brilho mínimo + serviço em primeiro plano + wake lock, para o jogo continuar rodando.
 */
public class MainActivity extends Activity {
    static final String SITE = "https://servidor.legendremake.com/h5/?moldura=1";
    // uma página por servidor (S1, S2…): todas continuam rodando, a de cima é a que aparece
    final LinkedHashMap<String, WebView> webs = new LinkedHashMap<>();
    WebView web;
    FrameLayout raiz;
    View bolsa;
    Atualizador atualizador;
    boolean emBolsa = false;
    final Handler ui = new Handler(Looper.getMainLooper());

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
        esconderBarras();
        atualizador = new Atualizador(this);
        raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);
        setContentView(raiz);
        web = criarWeb(SITE);
        atualizador.verificar(null);
    }

    /** Endereço (origem) do servidor do jogo, ou "" se não for um. Todos ficam em https://*.legendremake.com[:porta]/h5/ */
    static String servidorDe(String url) {
        try {
            Uri u = Uri.parse(url); String h = u.getHost(), c = u.getPath();
            if (!"https".equals(u.getScheme()) || h == null || !h.endsWith(".legendremake.com") || c == null || !(c.equals("/h5") || c.startsWith("/h5/"))) return "";
            return "https://" + h + (u.getPort() > 0 && u.getPort() != 443 ? ":" + u.getPort() : "");
        } catch (Exception e) { return ""; }
    }

    String servidorDaWeb(WebView w) { for (Map.Entry<String, WebView> e : webs.entrySet()) if (e.getValue() == w) return e.getKey(); return ""; }

    /** O outro servidor abre por cima e as contas do primeiro continuam rodando por baixo. Sem conta aberta, usa a mesma página. */
    void trocarServidor(WebView de, String url) {
        String alvo = servidorDe(url);
        if (webs.containsKey(alvo)) { maisUma(webs.get(alvo)); return; }
        de.evaluateJavascript("window.__lrContas?__lrContas():document.querySelectorAll('iframe').length", n -> {
            if (webs.containsKey(alvo)) { maisUma(webs.get(alvo)); return; }
            String pagina = alvo + "/h5/?moldura=1";
            if ("0".equals(n)) { abas.remove(servidorDaWeb(de)); webs.remove(servidorDaWeb(de)); webs.put(alvo, de); de.loadUrl(pagina); }
            else { WebView nova = criarWeb(pagina); mostrar(nova); }
        });
    }
    void maisUma(WebView w) { mostrar(w); w.evaluateJavascript("window.__lrAbaAcao&&__lrAbaAcao('mais',0)", null); }

    // ---------- contas dos dois servidores na mesma barra de abas (quem desenha é o painel) ----------
    final Map<String, JSONArray> abas = new LinkedHashMap<>();
    void receberAbas(WebView de, String json) {
        try { abas.put(servidorDaWeb(de), new JSONArray(json)); } catch (Exception e) { return; }
        avisarAbas();
    }
    void avisarAbas() {
        for (Map.Entry<String, WebView> e : webs.entrySet()) {
            JSONArray l = new JSONArray();
            try {
                for (Map.Entry<String, JSONArray> o : abas.entrySet())
                    if (!o.getKey().equals(e.getKey())) l.put(new JSONObject().put("origem", o.getKey()).put("abas", o.getValue()));
            } catch (Exception ignored) {}
            e.getValue().evaluateJavascript("window.__lrAbas&&__lrAbas(" + l + ")", null);
        }
    }
    void irPara(String origem, String acao, int i) {
        WebView w = webs.get(origem);
        if (w == null || !(acao.equals("abrir") || acao.equals("fechar"))) return;
        if (acao.equals("abrir")) mostrar(w);
        w.evaluateJavascript("window.__lrAbaAcao&&__lrAbaAcao('" + acao + "'," + i + ")", null);
    }

    void mostrar(WebView w) {
        if (web != null && web != w) {
            web.evaluateJavascript("window.__lrFrente&&__lrFrente(false)", null);
            w.evaluateJavascript("window.__lrFrente&&__lrFrente(true)", null);
        }
        web = w; w.bringToFront(); if (bolsa != null) bolsa.bringToFront(); w.requestFocus(); }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    WebView criarWeb(String site) {
        final WebView web = new WebView(this);
        webs.put(servidorDe(site), web);
        raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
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
        web.addJavascriptInterface(new Ponte(this, web), "LRAndroid");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                // só o jogo abre aqui (cada servidor na sua página); o resto (GitHub, Discord) vai para o navegador
                String s = servidorDe(url);
                if (!s.isEmpty()) {
                    if (s.equals(servidorDaWeb(v))) return false;
                    trocarServidor(v, url); return true;
                }
                if (url.startsWith("https://servidor.legendremake.com/")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
                return true;
            }
            @Override public void onPageFinished(WebView v, String url) { injetar(v); }
        });
        web.loadUrl(site);
        return web;
    }

    /** Injeta a ponte (window.lrApp) e o painel só na página da moldura, como o preload do PC. */
    void injetar(WebView web) {
        String codigo = atualizador.painel();
        String js = "(function(){if(!/moldura/.test(document.documentElement.className||''))return;if(window.__lrPainelAndroid)return;window.__lrPainelAndroid=1;"
            + "var A=window.LRAndroid;window.lrApp={versao:'v'+A.versao(),android:true,"
            + "atualizacao:function(){try{return JSON.parse(A.atualizacao())}catch(e){return null}},"
            + "autoAtualizar:function(on){return Promise.resolve(A.autoAtualizar(!!on))},"
            + "baixarLauncher:function(){return Promise.resolve(A.baixarApp())},"
            + "recarregar:function(){return Promise.resolve(A.recarregar())},"
            + "temas:function(){return {}},salvarTema:function(){return Promise.resolve(false)},removerTema:function(){return Promise.resolve(false)},abrirPastaTemas:function(){return Promise.resolve(false)},"
            + "registrarStatus:function(){},abrirPastaStatus:function(){return Promise.resolve(false)},"
            + "abas:function(j){A.abas(j)},irPara:function(o,a,i){A.irPara(o,a,i|0)},"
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
            for (WebView w : webs.values()) w.evaluateJavascript("window.__lrBolsaSaiu&&window.__lrBolsaSaiu()", null);
        }
    }
    final Runnable sairSeSegurou = () -> modoBolsa(false);

    // o jogo não pausa quando o app vai para o fundo: não chamamos web.onPause()/pauseTimers()
    @Override protected void onPause() { super.onPause(); }
    @Override protected void onResume() { super.onResume(); esconderBarras(); for (WebView w : webs.values()) w.onResume(); web.resumeTimers(); }
    @Override public void onBackPressed() { if (!emBolsa) moveTaskToBack(true); }
    @Override protected void onDestroy() { stopService(new Intent(this, BolsaService.class)); for (WebView w : webs.values()) w.destroy(); super.onDestroy(); }
}

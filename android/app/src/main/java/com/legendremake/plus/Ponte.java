package com.legendremake.plus;

import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;

/** window.LRAndroid: o que o painel usa do app (equivale ao preload do launcher do PC). */
public class Ponte {
    final MainActivity a; final android.webkit.WebView web;   // cada servidor tem a sua página e a sua ponte
    Ponte(MainActivity a, android.webkit.WebView web) { this.a = a; this.web = web; }
    @JavascriptInterface public String versao() { return BuildConfig.VERSION_NAME; }
    @JavascriptInterface public String painel() { return a.atualizador.painel(); }
    @JavascriptInterface public String atualizacao() { return a.atualizador.infoJson(); }
    @JavascriptInterface public boolean autoAtualizar(boolean on) { a.atualizador.ligar(on); return true; }
    @JavascriptInterface public boolean recarregar() { a.runOnUiThread(() -> web.reload()); return true; }
    @JavascriptInterface public boolean baixarApp() {
        String u = a.atualizador.paginaApp();
        if (u == null || !u.startsWith("https://github.com/DevGustavo771/")) return false;
        a.runOnUiThread(() -> a.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))));
        return true;
    }
    @JavascriptInterface public void abas(String json) { a.runOnUiThread(() -> a.receberAbas(web, json)); }
    @JavascriptInterface public void irPara(String origem, String acao, int i) { a.runOnUiThread(() -> a.irPara(String.valueOf(origem), String.valueOf(acao), i)); }
    @JavascriptInterface public void modoBolsa(boolean on) { a.runOnUiThread(() -> a.modoBolsa(on)); }
}

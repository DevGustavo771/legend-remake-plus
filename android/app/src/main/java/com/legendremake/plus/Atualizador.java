package com.legendremake.plus;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Mesma atualização do launcher do PC: lê atualizacao.json no GitHub, baixa o painel novo, confere o SHA-256
 * e passa a usar no próximo carregamento. "requer" é comparado com COMPAT (a ponte deste app equivale ao launcher 1.17.0).
 */
public class Atualizador {
    static final String RAW = "https://raw.githubusercontent.com/DevGustavo771/legend-remake-plus/main/";
    static final String COMPAT = "1.17.0";
    final Context ctx; final SharedPreferences prefs;
    String erro = null, baixouAgora = null, novidades = "", appNovo = null, appPagina = null, appNovidades = "";

    Atualizador(Context c) { ctx = c; prefs = c.getSharedPreferences("atualizacao", 0); }
    boolean ligada() { return prefs.getBoolean("ligada", true); }
    void ligar(boolean on) { prefs.edit().putBoolean("ligada", on).apply(); if (on) verificar(null); }
    String paginaApp() { return appPagina; }
    File arquivo() { return new File(ctx.getFilesDir(), "painel.js"); }

    static int cmp(String a, String b) {
        String[] x = (a == null ? "0" : a).split("\\."), y = (b == null ? "0" : b).split("\\.");
        for (int i = 0; i < 3; i++) {
            int p = i < x.length ? num(x[i]) : 0, q = i < y.length ? num(y[i]) : 0;
            if (p != q) return p - q;
        }
        return 0;
    }
    static int num(String s) { try { return Integer.parseInt(s.replaceAll("[^0-9]", "")); } catch (Exception e) { return 0; } }

    String versaoEmUso() {
        String v = prefs.getString("versao", null);
        if (ligada() && v != null && cmp(v, BuildConfig.PAINEL_VERSAO) > 0 && cmp(prefs.getString("requer", "9"), COMPAT) <= 0 && arquivo().exists()) return v;
        return BuildConfig.PAINEL_VERSAO;
    }
    /** O painel a injetar: o baixado (conferido de novo pelo hash) ou o que veio no APK. */
    String painel() {
        try {
            if (!versaoEmUso().equals(BuildConfig.PAINEL_VERSAO)) {
                byte[] b = ler(new java.io.FileInputStream(arquivo()));
                if (sha256(b).equals(prefs.getString("sha256", ""))) return new String(b, StandardCharsets.UTF_8);
            }
        } catch (Exception ignored) {}
        try { return new String(ler(ctx.getAssets().open("painel.js")), StandardCharsets.UTF_8); }
        catch (Exception e) { return "console.error('[Legend Remake Plus] painel ausente no APK')"; }
    }
    String infoJson() {
        try {
            JSONObject o = new JSONObject();
            o.put("painel", versaoEmUso()); o.put("app", BuildConfig.VERSION_NAME); o.put("ligada", ligada());
            o.put("erro", erro == null ? JSONObject.NULL : erro);
            if (baixouAgora != null) o.put("baixouAgora", new JSONObject().put("versao", baixouAgora).put("novidades", novidades));
            if (appNovo != null) o.put("launcherNovo", new JSONObject().put("versao", appNovo).put("pagina", appPagina).put("novidades", appNovidades));
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    void verificar(Runnable fim) {
        if (!ligada()) return;
        new Thread(() -> {
            try {
                JSONObject m = new JSONObject(new String(baixar(RAW + "atualizacao.json?t=" + System.currentTimeMillis()), StandardCharsets.UTF_8));
                JSONObject app = m.optJSONObject("android");
                if (app != null && cmp(app.optString("versao"), BuildConfig.VERSION_NAME) > 0) { appNovo = app.optString("versao"); appPagina = app.optString("pagina"); appNovidades = app.optString("novidades", ""); }
                JSONObject p = m.optJSONObject("painel");
                if (p == null) return;
                String v = p.optString("versao"), req = p.optString("requer", COMPAT), sha = p.optString("sha256");
                if (cmp(v, versaoEmUso()) <= 0 || cmp(req, COMPAT) > 0) return;
                if (v.equals(prefs.getString("versao", "")) && sha.equals(prefs.getString("sha256", ""))) return;
                byte[] b = baixar(RAW + p.optString("arquivo", "src/painel.js") + "?t=" + System.currentTimeMillis());
                if (!sha256(b).equals(sha)) throw new Exception("arquivo não confere");
                try (FileOutputStream f = new FileOutputStream(arquivo())) { f.write(b); }
                prefs.edit().putString("versao", v).putString("requer", req).putString("sha256", sha).apply();
                baixouAgora = v; novidades = p.optString("novidades", ""); erro = null;
            } catch (Exception e) { erro = String.valueOf(e.getMessage()); }
            if (fim != null) fim.run();
        }).start();
    }

    static byte[] baixar(String u) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setUseCaches(false);
        if (c.getResponseCode() != 200) throw new Exception("http " + c.getResponseCode());
        try (InputStream in = c.getInputStream()) { return ler(in); }
    }
    static byte[] ler(InputStream in) throws Exception {
        ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n;
        while ((n = in.read(buf)) > 0) o.write(buf, 0, n); in.close(); return o.toByteArray();
    }
    static String sha256(byte[] b) throws Exception {
        StringBuilder s = new StringBuilder();
        for (byte x : MessageDigest.getInstance("SHA-256").digest(b)) s.append(String.format("%02x", x));
        return s.toString();
    }
}

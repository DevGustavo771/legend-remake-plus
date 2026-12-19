package com.legendremake.plus;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Serviço em primeiro plano do modo bolsa: notificação fixa + wake lock, para o Android não congelar o app. */
public class BolsaService extends Service {
    PowerManager.WakeLock trava;

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String canal = "bolsa";
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(canal) == null)
            nm.createNotificationChannel(new NotificationChannel(canal, "Modo bolsa", NotificationManager.IMPORTANCE_LOW));
        PendingIntent abrir = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder nb = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, canal) : new Notification.Builder(this);
        Notification n = nb.setContentTitle("Legend Remake Plus")
            .setContentText("Modo bolsa: o jogo e as automações continuam rodando")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentIntent(abrir).setOngoing(true).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
        if (trava == null) {
            trava = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LegendRemakePlus:bolsa");
            trava.acquire(12 * 60 * 60 * 1000L);   // no máximo 12 h
        }
        return START_STICKY;
    }
    @Override public void onDestroy() { if (trava != null && trava.isHeld()) trava.release(); trava = null; super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}

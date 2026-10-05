package app.prakash.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/* Keeps a talk playing when the screen locks or you switch apps. Android treats an app with no foreground service
   as a background app and mutes or stops its audio. This service holds no data and does nothing but show one quiet
   "Listening" notification and keep the phone awake enough to stream. It is started only while a talk is playing
   and stopped when the talk pauses, ends or is closed. */
public class TalkService extends Service {
    static final String CH = "prakash-talk";
    private PowerManager.WakeLock lock;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CH, "Talk playing", NotificationManager.IMPORTANCE_LOW);
            c.setDescription("Shown while a talk is playing, so it keeps going with the screen off");
            c.setSound(null, null); c.enableVibration(false);
            nm.createNotificationChannel(c);
        }
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        Notification n = b.setSmallIcon(getResources().getIdentifier("ic_stat_prakash", "drawable", getPackageName()))
            .setContentTitle("Prakash").setContentText("A talk is playing").setOngoing(true).setContentIntent(pi)
            .setCategory(Notification.CATEGORY_TRANSPORT).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(7001, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(7001, n);
        if (lock == null) {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "prakash:talk");
            lock.setReferenceCounted(false);
        }
        if (!lock.isHeld()) lock.acquire(4 * 60 * 60 * 1000L);   // never longer than 4 h, whatever happens
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        if (lock != null && lock.isHeld()) lock.release();
        super.onDestroy();
    }
}

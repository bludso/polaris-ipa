package com.polaris.mediacontrols;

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
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

/**
 * Foreground service that renders the player notification with the
 * prev / play-pause / next controls and the seek bar (driven by the
 * MediaSession playback state). Playback itself stays in the WebView;
 * every button press is forwarded to JS via PolarisMediaControls.
 */
public class MediaControlService extends Service {

    private static final String CHANNEL_ID = "polaris-playback";
    private static final int NOTIFICATION_ID = 0x50;

    static MediaControlService sInstance;

    private MediaSessionCompat mSession;
    private String mTitle = "Track";
    private String mArtist = "";
    private long mDurationMs = 0;
    private long mPositionMs = 0;
    private boolean mPlaying = false;
    private boolean mStarted = false;
    private android.graphics.Bitmap mArt;
    private String mLastFetchedUrl;

    public static void start(Context context) {
        Intent intent = new Intent(context, MediaControlService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    public static void stop(Context context) {
        context.stopService(new Intent(context, MediaControlService.class));
    }

    @Override
    public void onCreate() {
        super.onCreate();
        sInstance = this;

        mSession = new MediaSessionCompat(this, "PolarisMediaControls");
        mSession.setFlags(
            MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS |
            MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mSession.setCallback(
            new MediaSessionCompat.Callback() {
                @Override
                public void onPlay() {
                    mPlaying = true;
                    refresh();
                    PolarisMediaControls.pushControl("play", mPositionMs / 1000.0);
                }

                @Override
                public void onPause() {
                    mPlaying = false;
                    refresh();
                    PolarisMediaControls.pushControl("pause", mPositionMs / 1000.0);
                }

                @Override
                public void onSkipToNext() {
                    PolarisMediaControls.pushControl("next", mPositionMs / 1000.0);
                }

                @Override
                public void onSkipToPrevious() {
                    PolarisMediaControls.pushControl("previous", mPositionMs / 1000.0);
                }

                @Override
                public void onSeekTo(long posMs) {
                    mPositionMs = posMs;
                    refresh();
                    PolarisMediaControls.pushControl("seek", posMs / 1000.0);
                }
            }
        );

        // apply anything the renderer pushed while the service was cold
        PolarisMediaControls.applyPending(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        // notification buttons arrive as action intents — route them through
        // the session transport so every path hits the same callbacks
        String action = intent != null ? intent.getAction() : null;
        if (action != null && mSession != null) {
            android.support.v4.media.session.MediaControllerCompat.TransportControls tc =
                mSession.getController().getTransportControls();
            switch (action) {
                case "play":
                    tc.play();
                    break;
                case "pause":
                    tc.pause();
                    break;
                case "next":
                    tc.skipToNext();
                    break;
                case "previous":
                    tc.skipToPrevious();
                    break;
                default:
                    break;
            }
        }

        // notification must be posted right away to satisfy the FGS contract
        refresh();
        mStarted = true;
        return START_NOT_STICKY;
    }

    public void updateTrack(String title, String artist, String artUrl, long durationMs) {
        mTitle = (title == null || title.isEmpty()) ? "Track" : title;
        mArtist = artist == null ? "" : artist;
        mDurationMs = Math.max(0, durationMs);
        if (artUrl != null && !artUrl.isEmpty() && !artUrl.equals(mLastFetchedUrl)) {
            mLastFetchedUrl = artUrl;
            fetchArt(artUrl);
        }
        refresh();
    }

    private void fetchArt(String url) {
        Thread t = new Thread(
            () -> {
                try {
                    java.net.HttpURLConnection c =
                        (java.net.HttpURLConnection) new java.net.URL(url).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    java.io.InputStream in = c.getInputStream();
                    android.graphics.Bitmap b = android.graphics.BitmapFactory.decodeStream(in);
                    in.close();
                    c.disconnect();
                    if (b != null) {
                        mArt = b;
                        refresh();
                    }
                } catch (Exception e) {
                    // no art is fine — the notification stays text-only
                }
            }
        );
        t.start();
    }

    public void updateState(boolean playing, long positionMs, long durationMs) {
        mPlaying = playing;
        mPositionMs = Math.max(0, positionMs);
        if (durationMs > 0) {
            mDurationMs = durationMs;
        }
        refresh();
    }

    private void refresh() {
        if (mSession == null) {
            return;
        }

        MediaMetadataCompat.Builder meta = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, mTitle)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, mArtist)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, mDurationMs);
        if (mArt != null) {
            meta.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, mArt);
        }
        mSession.setMetadata(meta.build());

        PlaybackStateCompat.Builder state = new PlaybackStateCompat.Builder()
            .setActions(
                PlaybackStateCompat.ACTION_PLAY |
                PlaybackStateCompat.ACTION_PAUSE |
                PlaybackStateCompat.ACTION_PLAY_PAUSE |
                PlaybackStateCompat.ACTION_SKIP_TO_NEXT |
                PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS |
                PlaybackStateCompat.ACTION_SEEK_TO
            )
            .setState(
                mPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                mPositionMs,
                mPlaying ? 1.0f : 0.0f
            );
        mSession.setPlaybackState(state.build());

        Notification notification = buildNotification();
        if (mStarted) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            nm.notify(NOTIFICATION_ID, notification);
        } else {
            startForegroundCompat(notification);
        }
    }

    private Notification buildNotification() {
        createChannel();

        Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent contentIntent = null;
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            contentIntent = PendingIntent.getActivity(
                this, 0, launchIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
            );
        }

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(mTitle)
            .setContentText(mArtist)
            .setContentIntent(contentIntent)
            .setOngoing(mPlaying)
            .setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setStyle(
                new MediaStyle()
                    .setMediaSession(mSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .addAction(action(1, "previous", PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS))
            .addAction(
                action(
                    2,
                    mPlaying ? "pause" : "play",
                    mPlaying ? PlaybackStateCompat.ACTION_PAUSE : PlaybackStateCompat.ACTION_PLAY
                )
            )
            .addAction(action(3, "next", PlaybackStateCompat.ACTION_SKIP_TO_NEXT));

        return b.build();
    }

    private NotificationCompat.Action action(int id, String action, long compatAction) {
        Intent intent = new Intent(this, MediaControlService.class).setAction(action);
        PendingIntent pi = PendingIntent.getService(
            this, id, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
        int icon;
        switch ((int) compatAction) {
            case (int) PlaybackStateCompat.ACTION_PLAY:
                icon = android.R.drawable.ic_media_play;
                break;
            case (int) PlaybackStateCompat.ACTION_PAUSE:
                icon = android.R.drawable.ic_media_pause;
                break;
            case (int) PlaybackStateCompat.ACTION_SKIP_TO_NEXT:
                icon = android.R.drawable.ic_media_next;
                break;
            default:
                icon = android.R.drawable.ic_media_previous;
                break;
        }
        return new NotificationCompat.Action(icon, action, pi);
    }

    private void createChannel() {
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID, "Playback", NotificationManager.IMPORTANCE_LOW
        );
        channel.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    @SuppressWarnings("deprecation")
    private void startForegroundCompat(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    @Override
    public void onDestroy() {
        if (mSession != null) {
            mSession.setActive(false);
            mSession.release();
            mSession = null;
        }
        if (sInstance == this) {
            sInstance = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}

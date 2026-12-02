package com.polaris.mediacontrols;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge between the WebView and the native MediaSession notification.
 * The renderer pushes track/state up; notification button presses come back
 * down as a "control" listener event dispatched to the WebView.
 */
@CapacitorPlugin(name = "PolarisMediaControls")
public class PolarisMediaControls extends Plugin {

    private static PolarisMediaControls instance;

    // the renderer can push track/state before the service exists (the start
    // call races the first updateTrack/updateState) — stash and apply on
    // service creation so the notification never shows the default title
    private static String pendingTitle;
    private static String pendingArtist;
    private static String pendingArt;
    private static long pendingDuration = -1;
    private static Boolean pendingPlaying;
    private static long pendingPosition = -1;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) {
            instance = null;
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        MediaControlService.start(getContext());
        call.resolve();
    }

    @PluginMethod
    public void updateTrack(PluginCall call) {
        String title = call.getString("title", "");
        String artist = call.getString("artist", "");
        String art = call.getString("art", null);
        long duration = (long) (call.getDouble("duration", 0.0) * 1000);
        MediaControlService service = MediaControlService.sInstance;
        if (service != null) {
            service.updateTrack(title, artist, art, duration);
        } else {
            pendingTitle = title;
            pendingArtist = artist;
            pendingArt = art;
            pendingDuration = duration;
        }
        call.resolve();
    }

    @PluginMethod
    public void updateState(PluginCall call) {
        boolean playing = call.getBoolean("playing", false);
        long position = (long) (call.getDouble("position", 0.0) * 1000);
        long duration = (long) (call.getDouble("duration", 0.0) * 1000);
        MediaControlService service = MediaControlService.sInstance;
        if (service != null) {
            service.updateState(playing, position, duration);
        } else {
            pendingPlaying = playing;
            pendingPosition = position;
            if (duration > 0) {
                pendingDuration = duration;
            }
        }
        call.resolve();
    }

    static void applyPending(MediaControlService service) {
        if (pendingTitle != null || pendingArtist != null || pendingDuration >= 0) {
            service.updateTrack(
                pendingTitle == null ? "" : pendingTitle,
                pendingArtist == null ? "" : pendingArtist,
                pendingArt,
                pendingDuration >= 0 ? pendingDuration : 0
            );
        }
        if (pendingPlaying != null || pendingPosition >= 0) {
            service.updateState(
                pendingPlaying != null && pendingPlaying,
                pendingPosition >= 0 ? pendingPosition : 0,
                pendingDuration >= 0 ? pendingDuration : 0
            );
        }
        pendingTitle = null;
        pendingArtist = null;
        pendingArt = null;
        pendingDuration = -1;
        pendingPlaying = null;
        pendingPosition = -1;
    }

    @PluginMethod
    public void stop(PluginCall call) {
        MediaControlService.stop(getContext());
        call.resolve();
    }

    static void pushControl(String action, double positionSeconds) {
        if (instance == null) {
            return;
        }
        JSObject data = new JSObject();
        data.put("action", action);
        data.put("position", positionSeconds);
        instance.notifyListeners("control", data);
    }
}

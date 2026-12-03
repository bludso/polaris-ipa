import Foundation
import UIKit
import Capacitor
import MediaPlayer
import AVFoundation

/**
 * iOS media controls: pushes now-playing info to the lock screen and
 * Control Center (MPNowPlayingInfoCenter) and routes remote commands
 * (play/pause/next/previous/seek) back to the WebView as 'control'
 * listener events — the same channel the Android service uses.
 */
@objc(PolarisMediaControlsPlugin)
public class PolarisMediaControlsPlugin: CAPPlugin {

    private var playing = false
    private var position: Double = 0
    private var duration: Double = 0
    private var title = ""
    private var artist = ""
    private var artwork: MPMediaItemArtwork?
    private var lastArtUrl = ""

    override public func load() {
        // the iOS half of background playback: playback category keeps the
        // WebView audio alive with UIBackgroundModes audio (set in Info.plist)
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {}
        setupRemoteCommands()
    }

    @objc func start(_ call: CAPPluginCall) {
        // no service lifecycle on iOS — nowPlayingInfo is the whole surface
        call.resolve()
    }

    @objc func updateTrack(_ call: CAPPluginCall) {
        title = call.getString("title") ?? ""
        artist = call.getString("artist") ?? ""
        duration = call.getDouble("duration") ?? 0
        let art = call.getString("art") ?? ""
        if !art.isEmpty && art != lastArtUrl {
            lastArtUrl = art
            fetchArtwork(art)
        }
        rebuild()
        call.resolve()
    }

    @objc func updateState(_ call: CAPPluginCall) {
        playing = call.getBool("playing") ?? false
        position = call.getDouble("position") ?? 0
        let d = call.getDouble("duration") ?? 0
        if d > 0 {
            duration = d
        }
        rebuild()
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        call.resolve()
    }

    // ---- remote command center ----

    private func setupRemoteCommands() {
        let c = MPRemoteCommandCenter.shared()

        c.playCommand.isEnabled = true
        c.playCommand.addTarget { [weak self] _ in
            self?.emit("play")
            return .success
        }

        c.pauseCommand.isEnabled = true
        c.pauseCommand.addTarget { [weak self] _ in
            self?.emit("pause")
            return .success
        }

        c.togglePlayPauseCommand.isEnabled = true
        c.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self else { return .commandFailed }
            self.emit(self.playing ? "pause" : "play")
            return .success
        }

        c.nextTrackCommand.isEnabled = true
        c.nextTrackCommand.addTarget { [weak self] _ in
            self?.emit("next")
            return .success
        }

        c.previousTrackCommand.isEnabled = true
        c.previousTrackCommand.addTarget { [weak self] _ in
            self?.emit("previous")
            return .success
        }

        c.changePlaybackPositionCommand.isEnabled = true
        c.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let e = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            self?.emit("seek", position: e.positionTime)
            return .success
        }
    }

    private func emit(_ action: String, position: Double? = nil) {
        var data: [String: Any] = ["action": action]
        if let position = position {
            data["position"] = position
        }
        notifyListeners("control", data: data)
    }

    // ---- now playing info ----

    private func rebuild() {
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: title,
            MPMediaItemPropertyArtist: artist,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0
        ]
        if let artwork = artwork {
            info[MPMediaItemPropertyArtwork] = artwork
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func fetchArtwork(_ rawUrl: String) {
        let url = artworkUrl(rawUrl)
        fetchImage(url) { [weak self] img in
            guard let self = self else { return }
            if let img = img {
                self.applyArtwork(img)
            } else if url.contains("maxresdefault") {
                // maxresdefault.jpg doesn't exist for every video
                let hq = url.replacingOccurrences(of: "maxresdefault", with: "hqdefault")
                self.fetchImage(hq) { [weak self] fallback in
                    if let fallback = fallback { self?.applyArtwork(fallback) }
                }
            }
        }
    }

    // UIImage can't decode WebP — the app serves vi_webp thumbs, so swap to
    // the jpg host before fetching
    private func artworkUrl(_ raw: String) -> String {
        return raw
            .replacingOccurrences(of: "vi_webp", with: "vi")
            .replacingOccurrences(of: ".webp", with: ".jpg")
    }

    private func fetchImage(_ url: String, _ done: @escaping (UIImage?) -> Void) {
        guard let u = URL(string: url) else { done(nil); return }
        URLSession.shared.dataTask(with: u) { data, _, _ in
            done(data.flatMap { UIImage(data: $0) })
        }.resume()
    }

    private func applyArtwork(_ img: UIImage) {
        DispatchQueue.main.async {
            self.artwork = MPMediaItemArtwork(boundsSize: img.size) { _ in img }
            self.rebuild()
        }
    }
}

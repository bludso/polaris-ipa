import { useState } from 'react'
import { useRouter } from 'expo-router'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import Slider from '@react-native-community/slider'
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { runOnJS, useAnimatedReaction, type SharedValue } from 'react-native-reanimated'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { Artwork } from '@/components/Artwork'
import { IconButton } from '@/components/IconButton'
import { LyricsView } from '@/components/LyricsView'
import { QueueSheet } from '@/components/QueueSheet'
import { SeekBar } from '@/components/SeekBar'
import { formatTime } from '@/lib/format'
import { usePlayer } from '@/providers/PlayerProvider'
import { useLibraryStore } from '@/stores/library'
import { selectCurrentTrack, usePlayerStore } from '@/stores/player'

function PlaybackTimes({ position, duration, fallback }: { position: SharedValue<number>; duration: SharedValue<number>; fallback: number }) {
  const [elapsed, setElapsed] = useState(0)
  const [total, setTotal] = useState(fallback)

  useAnimatedReaction(
    () => Math.floor(position.value),
    (value, previous) => {
      if (value !== previous) runOnJS(setElapsed)(value)
    }
  )
  useAnimatedReaction(
    () => Math.floor(duration.value),
    (value, previous) => {
      if (value !== previous) runOnJS(setTotal)(value)
    }
  )

  return (
    <View style={styles.times}>
      <Text style={styles.time}>{formatTime(elapsed)}</Text>
      <Text style={styles.time}>{formatTime(total || fallback)}</Text>
    </View>
  )
}

export default function PlayerScreen() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [mode, setMode] = useState<'now' | 'lyrics'>('now')
  const [queueOpen, setQueueOpen] = useState(false)
  const track = usePlayerStore(selectCurrentTrack)
  const playing = usePlayerStore((state) => state.playing)
  const loading = usePlayerStore((state) => state.loading)
  const error = usePlayerStore((state) => state.error)
  const shuffle = usePlayerStore((state) => state.shuffle)
  const repeat = usePlayerStore((state) => state.repeat)
  const volume = usePlayerStore((state) => state.volume)
  const liked = useLibraryStore((state) => Boolean(track && state.liked.some((item) => item.id === track.id)))
  const toggleLike = useLibraryStore((state) => state.toggleLike)
  const { position, duration, toggle, next, previous, seek, setVolume, setShuffle, cycleRepeat } = usePlayer()

  if (!track) {
    return (
      <View style={styles.empty}>
        <MaterialCommunityIcons name="music-note-off-outline" size={42} color="#796b8a" />
        <Text style={styles.emptyTitle}>Nothing playing</Text>
        <Pressable style={styles.emptyButton} onPress={() => router.back()} accessibilityRole="button"><Text style={styles.emptyButtonText}>Back to music</Text></Pressable>
      </View>
    )
  }

  const artworkSize = Math.min(width - 76, height * 0.39, 390)
  const repeatIcon = repeat === 'one' ? 'repeat-once' : 'repeat'

  return (
    <View style={styles.root}>
      {track.thumb ? <Image source={{ uri: track.thumb }} style={[StyleSheet.absoluteFill, { opacity: 0.38 }]} contentFit="cover" blurRadius={70} transition={300} /> : null}
      <LinearGradient colors={['#0d0a12ee', '#0d0a12c9', '#0d0a12']} locations={[0, 0.48, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />

      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <IconButton name="chevron-down" size={29} accessibilityLabel="Close now playing" onPress={() => router.back()} />
        <View style={styles.headerCopy}>
          <Text style={styles.headerEyebrow}>PLAYING FROM POLARIS</Text>
          <Text numberOfLines={1} style={styles.headerTitle}>{mode === 'now' ? 'Now playing' : 'Live lyrics'}</Text>
        </View>
        <IconButton name="playlist-music-outline" size={25} accessibilityLabel="Open queue" onPress={() => setQueueOpen(true)} />
      </View>

      <View style={styles.modeRow}>
        <Pressable style={[styles.mode, mode === 'now' && styles.activeMode]} onPress={() => setMode('now')} accessibilityRole="tab" accessibilityState={{ selected: mode === 'now' }}>
          <Text style={[styles.modeText, mode === 'now' && styles.activeModeText]}>Now playing</Text>
        </Pressable>
        <Pressable style={[styles.mode, mode === 'lyrics' && styles.activeMode]} onPress={() => setMode('lyrics')} accessibilityRole="tab" accessibilityState={{ selected: mode === 'lyrics' }}>
          <Text style={[styles.modeText, mode === 'lyrics' && styles.activeModeText]}>Lyrics</Text>
        </Pressable>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {mode === 'now' ? (
        <View style={styles.artStage}>
          <View style={[styles.artShadow, { width: artworkSize, height: artworkSize }]}>
            <Artwork track={track} size={artworkSize} radius={28} />
          </View>
          <View style={styles.trackCopy}>
            <Text numberOfLines={2} style={styles.title}>{track.title}</Text>
            <Text numberOfLines={1} style={styles.artist}>{track.artist}</Text>
          </View>
        </View>
      ) : (
        <View style={styles.lyricsStage}><LyricsView track={track} position={position} /></View>
      )}

      <View style={[styles.controls, { paddingBottom: insets.bottom + 16 }]}>
        <SeekBar position={position} duration={duration} onSeek={seek} />
        <PlaybackTimes position={position} duration={duration} fallback={track.seconds} />

        <View style={styles.transport}>
          <IconButton name="shuffle" size={25} color={shuffle ? '#c4a7ff' : '#756b82'} accessibilityLabel={shuffle ? 'Disable shuffle' : 'Enable shuffle'} onPress={() => setShuffle(!shuffle)} />
          <IconButton name="skip-previous" size={36} accessibilityLabel="Previous track" onPress={previous} />
          {loading ? (
            <View style={styles.playLoading}><ActivityIndicator size="large" color="#f6effc" /></View>
          ) : (
            <Pressable style={({ pressed }) => [styles.play, pressed && styles.playPressed]} onPress={toggle} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
              <MaterialCommunityIcons name={playing ? 'pause' : 'play'} size={34} color="#1c1029" />
            </Pressable>
          )}
          <IconButton name="skip-next" size={36} accessibilityLabel="Next track" onPress={next} />
          <IconButton name={repeatIcon} size={25} color={repeat !== 'off' ? '#c4a7ff' : '#756b82'} accessibilityLabel={`Repeat mode: ${repeat}`} onPress={cycleRepeat} />
        </View>

        <View style={styles.actions}>
          <IconButton name={liked ? 'heart' : 'heart-outline'} size={25} color={liked ? '#c4a7ff' : '#8b7e99'} accessibilityLabel={liked ? 'Unlike track' : 'Like track'} onPress={() => toggleLike(track)} />
          <View style={styles.volume}>
            <MaterialCommunityIcons name="volume-medium" size={20} color="#8b7e99" />
            <Slider
              value={volume}
              minimumValue={0}
              maximumValue={1}
              step={0.01}
              onValueChange={setVolume}
              minimumTrackTintColor="#c4a7ff"
              maximumTrackTintColor="#332b3d"
              thumbTintColor="#eee4fa"
              style={styles.volumeSlider}
              accessibilityLabel="Volume"
            />
          </View>
          <IconButton name="playlist-plus" size={24} color="#8b7e99" accessibilityLabel="Open queue" onPress={() => setQueueOpen(true)} />
        </View>
      </View>

      <QueueSheet visible={queueOpen} onClose={() => setQueueOpen(false)} />
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12', overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingBottom: 10 },
  headerCopy: { flex: 1, alignItems: 'center', gap: 3, paddingHorizontal: 12 },
  headerEyebrow: { color: '#8d7b9f', fontSize: 8, fontWeight: '800', letterSpacing: 1.5 },
  headerTitle: { color: '#e9e0f1', fontSize: 13, fontWeight: '700' },
  modeRow: { alignSelf: 'center', flexDirection: 'row', padding: 3, borderRadius: 19, backgroundColor: '#18121f', borderWidth: 1, borderColor: '#2d2336', marginTop: 4 },
  mode: { minWidth: 102, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  activeMode: { backgroundColor: '#33253f' },
  modeText: { color: '#81748f', fontSize: 11, fontWeight: '700' },
  activeModeText: { color: '#e5d5f7' },
  error: { color: '#ff9eaa', fontSize: 11, textAlign: 'center', paddingHorizontal: 24, paddingTop: 7 },
  artStage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingTop: 10 },
  artShadow: { shadowColor: '#000', shadowOpacity: 0.42, shadowRadius: 24, shadowOffset: { width: 0, height: 15 }, elevation: 12 },
  trackCopy: { alignSelf: 'stretch', alignItems: 'center', paddingTop: 24, gap: 6 },
  title: { color: '#f7f1fb', fontSize: 23, fontWeight: '900', letterSpacing: -0.6, textAlign: 'center' },
  artist: { color: '#a092ae', fontSize: 14 },
  lyricsStage: { flex: 1, minHeight: 120 },
  controls: { paddingHorizontal: 22, paddingTop: 4 },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -3, marginBottom: 10 },
  time: { color: '#7f728c', fontSize: 10, fontVariant: ['tabular-nums'] },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  play: { width: 66, height: 66, borderRadius: 33, backgroundColor: '#c4a7ff', alignItems: 'center', justifyContent: 'center', shadowColor: '#a77bea', shadowOpacity: 0.25, shadowRadius: 16, shadowOffset: { width: 0, height: 5 } },
  playPressed: { transform: [{ scale: 0.96 }], opacity: 0.85 },
  playLoading: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 },
  volume: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  volumeSlider: { flex: 1, height: 38 },
  empty: { flex: 1, backgroundColor: '#0d0a12', alignItems: 'center', justifyContent: 'center', gap: 15 },
  emptyTitle: { color: '#e9e0f2', fontSize: 18, fontWeight: '800' },
  emptyButton: { minHeight: 46, paddingHorizontal: 22, borderRadius: 15, backgroundColor: '#c4a7ff', alignItems: 'center', justifyContent: 'center' },
  emptyButtonText: { color: '#241432', fontWeight: '900' }
})

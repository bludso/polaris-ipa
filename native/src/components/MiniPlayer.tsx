import { NativeTabs } from 'expo-router/native-tabs'
import { router } from 'expo-router'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { Artwork } from '@/components/Artwork'
import { IconButton } from '@/components/IconButton'
import { MiniProgress } from '@/components/MiniProgress'
import { usePlayer } from '@/providers/PlayerProvider'
import { selectCurrentTrack, usePlayerStore } from '@/stores/player'

export function MiniPlayerContent({ placement = 'regular' }: { placement?: 'regular' | 'inline' }) {
  const track = usePlayerStore(selectCurrentTrack)
  const playing = usePlayerStore((state) => state.playing)
  const loading = usePlayerStore((state) => state.loading)
  const { toggle, next, position, duration } = usePlayer()

  if (!track) return null
  if (placement === 'inline') {
    return (
      <View style={styles.inline}>
        <IconButton name={playing ? 'pause' : 'play'} size={22} onPress={toggle} accessibilityLabel={playing ? 'Pause' : 'Play'} />
        <Pressable style={styles.inlineCopy} onPress={() => router.push('/player')}>
          <Text numberOfLines={1} style={styles.inlineTitle}>{track.title}</Text>
          <Text numberOfLines={1} style={styles.artist}>{track.artist}</Text>
        </Pressable>
        <IconButton name="skip-next" size={22} onPress={next} accessibilityLabel="Next track" />
      </View>
    )
  }

  return (
    <View style={styles.wrap}>
      <MiniProgress position={position} duration={duration} />
      <View style={styles.row}>
        <Pressable style={styles.main} onPress={() => router.push('/player')} accessibilityRole="button" accessibilityLabel="Open now playing">
          <Artwork track={track} size={44} radius={10} />
          <View style={styles.copy}>
            <Text numberOfLines={1} style={styles.title}>{track.title}</Text>
            <Text numberOfLines={1} style={styles.artist}>{track.artist}</Text>
          </View>
        </Pressable>
        {loading ? (
          <ActivityIndicator size="small" color="#c4a7ff" style={styles.loader} />
        ) : (
          <IconButton name={playing ? 'pause' : 'play'} size={25} onPress={toggle} accessibilityLabel={playing ? 'Pause' : 'Play'} />
        )}
        <IconButton name="skip-next" size={25} onPress={next} accessibilityLabel="Next track" />
      </View>
    </View>
  )
}

export function MiniPlayer() {
  const placement = NativeTabs.BottomAccessory.usePlacement()
  return <MiniPlayerContent placement={placement} />
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: '#17141d',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#2b2632'
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11
  },
  copy: {
    flex: 1,
    gap: 3
  },
  title: {
    color: '#f5f2fa',
    fontSize: 14,
    fontWeight: '700'
  },
  artist: {
    color: '#918a9c',
    fontSize: 11
  },
  loader: {
    marginHorizontal: 11
  },
  inline: {
    minHeight: 48,
    backgroundColor: '#17141d',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 6
  },
  inlineCopy: {
    flex: 1,
    gap: 2
  },
  inlineTitle: {
    color: '#f5f2fa',
    fontSize: 13,
    fontWeight: '700'
  }
})

import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Artwork } from '@/components/Artwork'
import { IconButton } from '@/components/IconButton'
import { usePlayer } from '@/providers/PlayerProvider'
import { useLibraryStore } from '@/stores/library'
import type { Track } from '@/types/music'

export function TrackRow({ track, queue, index, compact = false }: { track: Track; queue?: Track[]; index?: number; compact?: boolean }) {
  const { playTrack, playQueue, addToQueue } = usePlayer()
  const liked = useLibraryStore((state) => state.liked.some((item) => item.id === track.id))
  const toggleLike = useLibraryStore((state) => state.toggleLike)
  const queueIndex = index ?? queue?.findIndex((item) => item.id === track.id) ?? 0

  return (
    <View style={[styles.row, compact && styles.compact]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Play ${track.title}`}
        onPress={() => (queue ? void playQueue(queue, queueIndex) : void playTrack(track))}
        style={styles.main}
      >
        <Artwork track={track} size={compact ? 44 : 54} radius={compact ? 9 : 12} />
        <View style={styles.copy}>
          <Text numberOfLines={1} style={styles.title}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={styles.artist}>
            {track.artist}
          </Text>
        </View>
      </Pressable>
      <IconButton
        name={liked ? 'heart' : 'heart-outline'}
        size={20}
        color={liked ? '#c4a7ff' : '#8f899b'}
        accessibilityLabel={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
        onPress={() => toggleLike(track)}
      />
      <IconButton
        name="playlist-plus"
        size={21}
        color="#8f899b"
        accessibilityLabel={`Add ${track.title} to queue`}
        onPress={() => addToQueue(track)}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 70,
    paddingVertical: 8,
    paddingHorizontal: 18,
    gap: 4
  },
  compact: {
    minHeight: 60,
    paddingVertical: 6,
    paddingHorizontal: 12
  },
  main: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  copy: {
    flex: 1,
    gap: 4
  },
  title: {
    color: '#f5f2fa',
    fontSize: 15,
    fontWeight: '700'
  },
  artist: {
    color: '#96909f',
    fontSize: 12
  }
})

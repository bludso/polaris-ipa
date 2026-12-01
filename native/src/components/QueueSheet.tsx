import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { IconButton } from '@/components/IconButton'
import { TrackRow } from '@/components/TrackRow'
import { EmptyState } from '@/components/EmptyState'
import { usePlayer } from '@/providers/PlayerProvider'
import { usePlayerStore } from '@/stores/player'

export function QueueSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const queue = usePlayerStore((state) => state.queue)
  const currentId = usePlayerStore((state) => state.currentId)
  const { removeFromQueue, clearQueue } = usePlayer()

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close queue" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Up next</Text>
            <Text style={styles.subtitle}>{queue.length} tracks in this queue</Text>
          </View>
          <IconButton name="close" size={24} accessibilityLabel="Close queue" onPress={onClose} />
        </View>
        {queue.length ? (
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            {queue.map((track, index) => (
              <View key={`${track.id}-${index}`} style={track.id === currentId ? styles.current : undefined}>
                <TrackRow track={track} queue={queue} index={index} compact />
                <IconButton name="close" size={16} color="#6f687a" accessibilityLabel={`Remove ${track.title} from queue`} onPress={() => removeFromQueue(track.id)} />
              </View>
            ))}
          </ScrollView>
        ) : (
          <EmptyState icon="playlist-music-outline" title="Queue is empty" detail="Add tracks from Search or your Library." />
        )}
        {queue.length > 0 && (
          <Pressable style={styles.clear} onPress={clearQueue} accessibilityRole="button">
            <Text style={styles.clearText}>Clear queue</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#00000099'
  },
  sheet: {
    maxHeight: '82%',
    backgroundColor: '#151219',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 1,
    borderTopColor: '#302938',
    paddingTop: 9
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 4,
    backgroundColor: '#51495d',
    alignSelf: 'center',
    marginBottom: 8
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12
  },
  title: {
    color: '#f6f1fa',
    fontSize: 21,
    fontWeight: '800'
  },
  subtitle: {
    color: '#8b8495',
    fontSize: 12,
    marginTop: 3
  },
  list: {
    paddingBottom: 12
  },
  current: {
    backgroundColor: '#211b2b',
    borderRadius: 12,
    marginHorizontal: 8
  },
  clear: {
    marginHorizontal: 18,
    paddingVertical: 14,
    alignItems: 'center',
    borderRadius: 14,
    backgroundColor: '#241d2e'
  },
  clearText: {
    color: '#c7b5e1',
    fontWeight: '700',
    fontSize: 14
  }
})

import { useState } from 'react'
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { EmptyState } from '@/components/EmptyState'
import { IconButton } from '@/components/IconButton'
import { TrackRow } from '@/components/TrackRow'
import { usePlayer } from '@/providers/PlayerProvider'
import { useLibraryStore } from '@/stores/library'
import { usePlayerStore } from '@/stores/player'
import type { Playlist } from '@/types/music'

type Section = 'liked' | 'recent' | 'playlists'

export default function LibraryScreen() {
  const [section, setSection] = useState<Section>('liked')
  const [selected, setSelected] = useState<Playlist | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const liked = useLibraryStore((state) => state.liked)
  const recent = useLibraryStore((state) => state.recent)
  const playlists = useLibraryStore((state) => state.playlists)
  const savePlaylist = useLibraryStore((state) => state.savePlaylist)
  const deletePlaylist = useLibraryStore((state) => state.deletePlaylist)
  const queue = usePlayerStore((state) => state.queue)
  const { playQueue } = usePlayer()

  const tracks = selected ? selected.tracks : section === 'liked' ? liked : section === 'recent' ? recent : []
  const title = selected?.name || section === 'liked' ? (selected?.name || 'Liked songs') : section === 'recent' ? 'Recently played' : 'Playlists'

  const create = () => {
    const source = liked.length ? liked : queue
    if (!source.length) {
      Alert.alert('Nothing to save', 'Like a song or add tracks to the queue first.')
      return
    }
    savePlaylist(name, source)
    setName('')
    setCreating(false)
    setSection('playlists')
    setSelected(null)
  }

  const leave = () => {
    Alert.alert('Synced to your account', 'Liked songs and playlists sync to your Polaris account automatically.')
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>YOUR COLLECTION</Text>
          <Text style={styles.title}>Library</Text>
        </View>
        <IconButton name="cloud-sync-outline" size={23} color="#8e819e" accessibilityLabel="Library sync status" onPress={leave} />
      </View>

      {!selected ? (
        <View style={styles.tabs}>
          {(['liked', 'recent', 'playlists'] as Section[]).map((item) => (
            <Pressable key={item} style={[styles.tab, section === item && styles.activeTab]} onPress={() => setSection(item)} accessibilityRole="tab" accessibilityState={{ selected: section === item }}>
              <Text style={[styles.tabText, section === item && styles.activeTabText]}>
                {item === 'liked' ? `Liked ${liked.length}` : item === 'recent' ? 'Recent' : `Playlists ${playlists.length}`}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Pressable style={styles.back} onPress={() => setSelected(null)} accessibilityRole="button">
          <MaterialCommunityIcons name="arrow-left" size={19} color="#bda5dd" />
          <Text style={styles.backText}>All playlists</Text>
        </Pressable>
      )}

      <View style={styles.sectionHeader}>
        <View style={styles.sectionCopy}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSubtitle}>{selected || section !== 'playlists' ? `${tracks.length} tracks` : `${playlists.length} saved mixes`}</Text>
        </View>
        {tracks.length ? (
          <Pressable style={styles.playAll} onPress={() => void playQueue(tracks)} accessibilityRole="button" accessibilityLabel={`Play ${title}`}>
            <MaterialCommunityIcons name="play" size={17} color="#241432" />
            <Text style={styles.playAllText}>Play all</Text>
          </Pressable>
        ) : null}
        {section === 'playlists' && !selected ? (
          <IconButton name="playlist-plus" size={25} color="#c4a7ff" accessibilityLabel="Create playlist" onPress={() => setCreating((value) => !value)} />
        ) : null}
      </View>

      {creating ? (
        <View style={styles.createCard}>
          <Text style={styles.createTitle}>Save a new playlist</Text>
          <Text style={styles.createHint}>Starts with {liked.length ? 'your liked songs' : 'the current queue'}.</Text>
          <View style={styles.createRow}>
            <TextInput value={name} onChangeText={setName} placeholder="Playlist name" placeholderTextColor="#6e637b" style={styles.createInput} autoFocus />
            <Pressable style={styles.createButton} onPress={create} accessibilityRole="button"><Text style={styles.createButtonText}>Save</Text></Pressable>
          </View>
        </View>
      ) : null}

      {section === 'playlists' && !selected ? (
        playlists.length ? (
          <View style={styles.playlistList}>
            {playlists.map((playlist, index) => (
              <View key={playlist.id} style={styles.playlistRow}>
                <Pressable style={styles.playlistMain} onPress={() => setSelected(playlist)} accessibilityRole="button" accessibilityLabel={`Open ${playlist.name}`}>
                  <View style={[styles.playlistArt, { backgroundColor: ['#2a1d38', '#172b2c', '#30251a', '#251c33'][index % 4] }]}>
                    <MaterialCommunityIcons name="playlist-music" size={27} color="#cbb3ef" />
                  </View>
                  <View style={styles.playlistCopy}>
                    <Text numberOfLines={1} style={styles.playlistTitle}>{playlist.name}</Text>
                    <Text style={styles.playlistMeta}>{playlist.tracks.length} tracks</Text>
                  </View>
                </Pressable>
                <IconButton name="play" size={21} accessibilityLabel={`Play ${playlist.name}`} onPress={() => void playQueue(playlist.tracks)} />
                <IconButton name="delete-outline" size={20} color="#776c82" accessibilityLabel={`Delete ${playlist.name}`} onPress={() => Alert.alert('Delete playlist?', playlist.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => deletePlaylist(playlist.id) }])} />
              </View>
            ))}
          </View>
        ) : (
          <EmptyState icon="playlist-plus" title="No playlists yet" detail="Create one from your liked songs or current queue." />
        )
      ) : tracks.length ? (
        <View style={styles.trackList}>
          {tracks.map((track, index) => <TrackRow key={track.id} track={track} queue={tracks} index={index} />)}
        </View>
      ) : (
        <EmptyState
          icon={section === 'liked' ? 'heart-outline' : 'history'}
          title={section === 'liked' ? 'No liked songs' : 'No listening history'}
          detail={section === 'liked' ? 'Tap the heart beside any track to keep it here.' : 'Tracks you play will appear here.'}
        />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  content: { paddingTop: 24, paddingBottom: 190 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  eyebrow: { color: '#a98cd7', fontSize: 10, fontWeight: '800', letterSpacing: 1.7 },
  title: { color: '#f7f2fb', fontSize: 33, fontWeight: '900', letterSpacing: -1.1, marginTop: 6 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 12 },
  tab: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 20, backgroundColor: '#18131f', borderWidth: 1, borderColor: '#28202f' },
  activeTab: { backgroundColor: '#30223f', borderColor: '#654985' },
  tabText: { color: '#8d819a', fontSize: 12, fontWeight: '700' },
  activeTabText: { color: '#dcc7fa' },
  back: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 20, paddingTop: 22 },
  backText: { color: '#bda5dd', fontSize: 13, fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 14 },
  sectionCopy: { flex: 1, gap: 4 },
  sectionTitle: { color: '#eee7f5', fontSize: 20, fontWeight: '800', letterSpacing: -0.4 },
  sectionSubtitle: { color: '#7f738c', fontSize: 11 },
  playAll: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, borderRadius: 19, backgroundColor: '#c4a7ff' },
  playAllText: { color: '#241432', fontSize: 12, fontWeight: '900' },
  createCard: { marginHorizontal: 20, marginBottom: 12, padding: 16, borderRadius: 18, backgroundColor: '#19131f', borderWidth: 1, borderColor: '#30243a' },
  createTitle: { color: '#e7ddf1', fontSize: 14, fontWeight: '800' },
  createHint: { color: '#7f728c', fontSize: 11, marginTop: 4 },
  createRow: { flexDirection: 'row', gap: 9, marginTop: 13 },
  createInput: { flex: 1, minHeight: 46, borderRadius: 13, paddingHorizontal: 12, color: '#f0e9f7', backgroundColor: '#0f0c13' },
  createButton: { minWidth: 68, minHeight: 46, borderRadius: 13, backgroundColor: '#c4a7ff', alignItems: 'center', justifyContent: 'center' },
  createButtonText: { color: '#241432', fontWeight: '900' },
  playlistList: { paddingHorizontal: 12 },
  playlistRow: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, paddingVertical: 8 },
  playlistMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  playlistArt: { width: 54, height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  playlistCopy: { flex: 1, gap: 5 },
  playlistTitle: { color: '#eee7f5', fontSize: 14, fontWeight: '700' },
  playlistMeta: { color: '#807489', fontSize: 11 },
  trackList: { paddingHorizontal: 2 }
})

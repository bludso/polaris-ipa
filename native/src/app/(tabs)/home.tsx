import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { Artwork } from '@/components/Artwork'
import { EmptyState } from '@/components/EmptyState'
import { IconButton } from '@/components/IconButton'
import { SectionHeader } from '@/components/SectionHeader'
import { TrackRow } from '@/components/TrackRow'
import { usePlayer } from '@/providers/PlayerProvider'
import { useAuthStore } from '@/stores/auth'
import { useLibraryStore } from '@/stores/library'

export default function HomeScreen() {
  const recent = useLibraryStore((state) => state.recent)
  const liked = useLibraryStore((state) => state.liked)
  const playlists = useLibraryStore((state) => state.playlists)
  const username = useAuthStore((state) => state.user?.username)
  const { playQueue } = usePlayer()

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <View style={styles.mark}><MaterialCommunityIcons name="music-clef-treble" size={23} color="#e5d5ff" /></View>
          <Text style={styles.brand}>Polaris</Text>
        </View>
        <View style={styles.hostPill}>
          <View style={styles.dot} />
          <Text numberOfLines={1} style={styles.host}>{username || 'Signed in'}</Text>
        </View>
      </View>

      <View style={styles.intro}>
        <Text style={styles.eyebrow}>YOUR SPACE</Text>
        <Text style={styles.title}>Pick up the rhythm.</Text>
        <Text style={styles.subtitle}>Recent tracks, liked songs, and the mixes you built.</Text>
      </View>

      {liked.length ? (
        <Pressable style={styles.shuffleCard} onPress={() => void playQueue(liked)} accessibilityRole="button" accessibilityLabel="Shuffle liked songs">
          <View style={styles.shuffleIcon}><MaterialCommunityIcons name="shuffle-variant" size={27} color="#241335" /></View>
          <View style={styles.shuffleCopy}>
            <Text style={styles.shuffleTitle}>Liked song shuffle</Text>
            <Text style={styles.shuffleSubtitle}>{liked.length} tracks · play now</Text>
          </View>
          <MaterialCommunityIcons name="play-circle" size={40} color="#d5bcff" />
        </Pressable>
      ) : null}

      <SectionHeader title="Jump back in" action={recent.length ? <Text style={styles.count}>{recent.length} tracks</Text> : undefined} />
      {recent.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentList}>
          {recent.slice(0, 12).map((track, index) => (
            <Pressable key={track.id} style={styles.recentCard} onPress={() => void playQueue(recent, index)} accessibilityRole="button" accessibilityLabel={`Play ${track.title}`}>
              <Artwork track={track} size={150} radius={18} />
              <Text numberOfLines={1} style={styles.cardTitle}>{track.title}</Text>
              <Text numberOfLines={1} style={styles.cardArtist}>{track.artist}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <EmptyState icon="history" title="Nothing played yet" detail="Search for a song and start a track. Your recent music will appear here." />
      )}

      {playlists.length ? (
        <>
          <SectionHeader title="Your playlists" action={<Text style={styles.count}>{playlists.length}</Text>} />
          <View style={styles.playlistWrap}>
            {playlists.slice(0, 6).map((playlist) => (
              <Pressable key={playlist.id} style={styles.playlistRow} onPress={() => playlist.tracks.length && void playQueue(playlist.tracks)} accessibilityRole="button" accessibilityLabel={`Play ${playlist.name}`}>
                <View style={styles.playlistIcon}><MaterialCommunityIcons name="playlist-music" size={25} color="#bda1eb" /></View>
                <View style={styles.playlistCopy}>
                  <Text numberOfLines={1} style={styles.playlistTitle}>{playlist.name}</Text>
                  <Text style={styles.playlistSubtitle}>{playlist.tracks.length} tracks</Text>
                </View>
                <IconButton name="play" size={22} accessibilityLabel={`Play ${playlist.name}`} onPress={() => void playQueue(playlist.tracks)} />
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      {liked.length ? (
        <>
          <SectionHeader title="Liked songs" action={<Text style={styles.count}>{liked.length}</Text>} />
          <View style={styles.list}>
            {liked.slice(0, 5).map((track) => <TrackRow key={track.id} track={track} queue={liked} />)}
          </View>
        </>
      ) : null}

      <View style={styles.connectionNote}>
        <MaterialCommunityIcons name="cloud-sync-outline" size={18} color="#8f7ca8" />
        <Text style={styles.connectionText}>Synced to your Polaris account</Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  content: { paddingTop: 14, paddingBottom: 190 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  mark: { width: 34, height: 34, borderRadius: 12, backgroundColor: '#2a1e39', alignItems: 'center', justifyContent: 'center' },
  brand: { color: '#f3ecfa', fontSize: 19, fontWeight: '900', letterSpacing: -0.5 },
  hostPill: { maxWidth: '46%', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 20, backgroundColor: '#17131e' },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#70d6a2' },
  host: { color: '#9a8daa', fontSize: 10, flexShrink: 1 },
  intro: { paddingHorizontal: 20, paddingTop: 38, paddingBottom: 24 },
  eyebrow: { color: '#a98cd7', fontSize: 10, fontWeight: '800', letterSpacing: 1.7 },
  title: { color: '#f7f2fb', fontSize: 31, fontWeight: '900', letterSpacing: -1.1, marginTop: 7 },
  subtitle: { color: '#8b8297', fontSize: 13, lineHeight: 20, marginTop: 9 },
  shuffleCard: { marginHorizontal: 20, marginBottom: 4, padding: 17, borderRadius: 21, backgroundColor: '#c4a7ff', flexDirection: 'row', alignItems: 'center', gap: 13 },
  shuffleIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: '#a986ee', alignItems: 'center', justifyContent: 'center' },
  shuffleCopy: { flex: 1, gap: 4 },
  shuffleTitle: { color: '#21142f', fontSize: 16, fontWeight: '900' },
  shuffleSubtitle: { color: '#4c3567', fontSize: 11, fontWeight: '700' },
  count: { color: '#7e748c', fontSize: 12 },
  recentList: { paddingHorizontal: 20, gap: 14 },
  recentCard: { width: 150 },
  cardTitle: { color: '#eee8f5', fontSize: 13, fontWeight: '700', marginTop: 10 },
  cardArtist: { color: '#837a90', fontSize: 11, marginTop: 4 },
  playlistWrap: { paddingHorizontal: 20 },
  playlistRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  playlistIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: '#1f1829', alignItems: 'center', justifyContent: 'center' },
  playlistCopy: { flex: 1, gap: 4 },
  playlistTitle: { color: '#eee8f5', fontSize: 14, fontWeight: '700' },
  playlistSubtitle: { color: '#81778e', fontSize: 11 },
  list: { paddingHorizontal: 2 },
  connectionNote: { margin: 20, marginTop: 34, padding: 15, borderRadius: 15, backgroundColor: '#131019', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  connectionText: { color: '#786b8c', fontSize: 11 }
})

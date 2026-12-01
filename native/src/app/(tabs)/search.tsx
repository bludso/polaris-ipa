import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { EmptyState } from '@/components/EmptyState'
import { IconButton } from '@/components/IconButton'
import { TrackRow } from '@/components/TrackRow'
import { searchTracks } from '@/api/client'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { usePlayer } from '@/providers/PlayerProvider'

export default function SearchScreen() {
  const [input, setInput] = useState('')
  const query = useDebouncedValue(input.trim(), 180)
  const { prefetch } = usePlayer()
  const results = useQuery({
    queryKey: ['search', query, 'youtube'],
    queryFn: ({ signal }) => searchTracks(query, signal),
    enabled: query.length >= 2,
    staleTime: 5 * 60_000,
    gcTime: 10 * 60_000
  })
  const tracks = useMemo(() => results.data || [], [results.data])

  useEffect(() => {
    if (!tracks.length) return
    const timer = setTimeout(() => tracks.slice(0, 5).forEach(prefetch), 120)
    return () => clearTimeout(timer)
  }, [prefetch, tracks])

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>FIND YOUR NEXT TRACK</Text>
        <Text style={styles.title}>Search</Text>
        <View style={styles.searchBox}>
          <MaterialCommunityIcons name="magnify" size={22} color="#8d7ca3" />
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder="Songs, artists, albums"
            placeholderTextColor="#6f657b"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={styles.input}
            accessibilityLabel="Search music"
          />
          {input ? <IconButton name="close" size={19} color="#81758f" accessibilityLabel="Clear search" onPress={() => setInput('')} /> : null}
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {!query ? (
          <EmptyState icon="magnify" title="What do you want to hear?" detail="Search is debounced, cancellable, and cached. Your host handles the music lookup." />
        ) : query.length < 2 ? (
          <EmptyState icon="keyboard-outline" title="Keep typing" detail="Use at least two characters to search." />
        ) : results.isFetching && !tracks.length ? (
          <View style={styles.loading}><ActivityIndicator color="#c4a7ff" size="large" /><Text style={styles.hint}>Searching your host…</Text></View>
        ) : results.isError ? (
          <EmptyState icon="cloud-alert-outline" title="Search failed" detail={results.error instanceof Error ? results.error.message : 'The Polaris host could not be reached.'} />
        ) : tracks.length ? (
          <>
            <View style={styles.resultHeader}>
              <Text style={styles.resultTitle}>Results</Text>
              <Text style={styles.resultCount}>{tracks.length} tracks</Text>
            </View>
            {results.isFetching ? <View style={styles.refreshing}><ActivityIndicator size="small" color="#a78acb" /></View> : null}
            <View style={styles.list}>
              {tracks.map((track, index) => <TrackRow key={track.id} track={track} queue={tracks} index={index} />)}
            </View>
          </>
        ) : (
          <EmptyState icon="music-off-outline" title="No tracks found" detail="Try a different title or artist name." />
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  header: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 18 },
  eyebrow: { color: '#a98cd7', fontSize: 10, fontWeight: '800', letterSpacing: 1.7 },
  title: { color: '#f7f2fb', fontSize: 33, fontWeight: '900', letterSpacing: -1.1, marginTop: 6, marginBottom: 20 },
  searchBox: { minHeight: 54, borderRadius: 17, backgroundColor: '#19141f', borderWidth: 1, borderColor: '#2b2334', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, gap: 10 },
  input: { flex: 1, color: '#f2ecf8', fontSize: 16, paddingVertical: 14 },
  content: { paddingBottom: 190, flexGrow: 1 },
  loading: { flex: 1, minHeight: 260, alignItems: 'center', justifyContent: 'center', gap: 14 },
  hint: { color: '#85798f', fontSize: 13 },
  resultHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 10 },
  resultTitle: { color: '#dcd3e6', fontSize: 14, fontWeight: '800' },
  resultCount: { color: '#776c84', fontSize: 11 },
  refreshing: { position: 'absolute', right: 22, top: 42 },
  list: { paddingHorizontal: 2 }
})

import { Image } from 'expo-image'
import { StyleSheet, Text, View } from 'react-native'
import { initials } from '@/lib/format'
import type { Track } from '@/types/music'

export function Artwork({ track, size = 56, radius = 12 }: { track: Pick<Track, 'title' | 'thumb'>; size?: number; radius?: number }) {
  if (!track.thumb) {
    return (
      <View style={[styles.fallback, { width: size, height: size, borderRadius: radius }]}>
        <Text style={[styles.initials, { fontSize: Math.max(14, size * 0.28) }]}>{initials(track.title)}</Text>
      </View>
    )
  }
  return (
    <Image
      source={{ uri: track.thumb }}
      style={{ width: size, height: size, borderRadius: radius }}
      contentFit="cover"
      transition={180}
      cachePolicy="memory-disk"
    />
  )
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: '#31283f',
    alignItems: 'center',
    justifyContent: 'center'
  },
  initials: {
    color: '#e9ddff',
    fontWeight: '800'
  }
})

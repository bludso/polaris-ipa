import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import Animated, { interpolate, runOnJS, useAnimatedReaction, useAnimatedStyle, type SharedValue } from 'react-native-reanimated'
import { EmptyState } from '@/components/EmptyState'
import { fetchLyrics } from '@/api/client'
import { activeLineIndex, buildTimedLines } from '@/lib/lyricsTiming'
import { usePlayer } from '@/providers/PlayerProvider'
import type { TimedLine, TimedWord, Track } from '@/types/music'

function Word({ word, position, active, spaced }: { word: TimedWord; position: SharedValue<number>; active: boolean; spaced: boolean }) {
  const style = useAnimatedStyle(() => {
    if (!active) return { opacity: 0.42 }
    const progress = interpolate(position.value, [word.start, Math.max(word.end, word.start + 0.01)], [0, 1], 'clamp')
    return { opacity: 0.42 + progress * 0.58 }
  })
  return <Animated.Text style={style}>{word.text}{spaced ? ' ' : ''}</Animated.Text>
}

export function LyricsView({ track, position }: { track: Track; position: SharedValue<number> }) {
  const { seek } = usePlayer()
  const listRef = useRef<FlatList<TimedLine>>(null)
  const [active, setActive] = useState(-1)
  const lyrics = useQuery({
    queryKey: ['lyrics', track.id, track.title, track.artist, track.album],
    queryFn: ({ signal }) => fetchLyrics(track, signal),
    staleTime: 12 * 60 * 60 * 1000
  })

  const lines = useMemo(
    () => buildTimedLines(lyrics.data?.lines || [], track.seconds || 0),
    [lyrics.data?.lines, track.seconds]
  )
  const linesRef = useRef(lines)

  useEffect(() => {
    linesRef.current = lines
  }, [lines])

  useAnimatedReaction(
    () => activeLineIndex(linesRef.current, position.value),
    (next, previous) => {
      if (next !== previous) runOnJS(setActive)(next)
    },
    [lines]
  )

  useEffect(() => {
    if (active >= 0) {
      listRef.current?.scrollToIndex({ index: active, animated: true, viewPosition: 0.42 })
    }
  }, [active])

  if (lyrics.isLoading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color="#c4a7ff" />
        <Text style={styles.hint}>Finding synced lyrics…</Text>
      </View>
    )
  }

  if (lyrics.isError) {
    return <EmptyState icon="text-search" title="Lyrics unavailable" detail={lyrics.error instanceof Error ? lyrics.error.message : 'Try again when the host is online.'} />
  }

  if (!lines.length) {
    return (
      <ScrollView contentContainerStyle={styles.plainContent} showsVerticalScrollIndicator={false}>
        <Text selectable style={styles.plain}>{lyrics.data?.plain || 'No lyrics found for this track.'}</Text>
      </ScrollView>
    )
  }

  return (
    <FlatList
      ref={listRef}
      data={lines}
      keyExtractor={(line, index) => `${line.time}-${index}`}
      contentContainerStyle={styles.listContent}
      onScrollToIndexFailed={({ index, averageItemLength }) => listRef.current?.scrollToOffset({ offset: Math.max(0, averageItemLength * index - averageItemLength * 2), animated: false })}
      renderItem={({ item, index }) => {
        const isActive = index === active
        return (
          <Pressable style={styles.line} onPress={() => void seek(item.time)} accessibilityRole="button" accessibilityLabel={`Seek to ${item.text}`}>
            <Text style={[styles.lyric, isActive && styles.activeLyric]}>
              {item.words.map((word, wordIndex) => (
                <Word key={`${wordIndex}-${word.text}`} word={word} position={position} active={isActive} spaced={wordIndex < item.words.length - 1} />
              ))}
            </Text>
          </Pressable>
        )
      }}
    />
  )
}

const styles = StyleSheet.create({
  centered: {
    minHeight: 280,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14
  },
  hint: {
    color: '#8e8799',
    fontSize: 13
  },
  listContent: {
    paddingVertical: 140
  },
  line: {
    minHeight: 88,
    justifyContent: 'center',
    paddingHorizontal: 28
  },
  lyric: {
    color: '#8d8499',
    fontSize: 25,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.5
  },
  activeLyric: {
    color: '#f4effa'
  },
  plainContent: {
    paddingHorizontal: 28,
    paddingVertical: 26
  },
  plain: {
    color: '#d6cfdf',
    fontSize: 17,
    lineHeight: 29
  }
})

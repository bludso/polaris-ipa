import { useCallback, useMemo, useState } from 'react'
import { PanResponder, StyleSheet, View } from 'react-native'
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated'

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function SeekBar({
  position,
  duration,
  onSeek
}: {
  position: SharedValue<number>
  duration: SharedValue<number>
  onSeek: (seconds: number) => Promise<void>
}) {
  const [width, setWidth] = useState(0)

  const update = useCallback((locationX: number) => {
    const total = duration.value
    if (!total || !width) return 0
    const ratio = clamp(locationX / width, 0, 1)
    const next = ratio * total
    position.set(next)
    return next
  }, [duration, position, width])

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => update(event.nativeEvent.locationX),
        onPanResponderMove: (event) => update(event.nativeEvent.locationX),
        onPanResponderRelease: (event) => {
          const next = update(event.nativeEvent.locationX)
          void onSeek(next)
        },
        onPanResponderTerminate: (event) => update(event.nativeEvent.locationX)
      }),
    [onSeek, update]
  )

  const fill = useAnimatedStyle(() => ({
    transform: [{ scaleX: interpolate(position.value, [0, Math.max(duration.value, 1)], [0, 1]) }]
  }))
  const knob = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(position.value, [0, Math.max(duration.value, 1)], [0, Math.max(width - 16, 0)]) }
    ]
  }))

  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel="Playback position"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={styles.hitArea}
      {...responder.panHandlers}
    >
      <View style={styles.track}>
        <Animated.View style={[styles.fill, fill]} />
      </View>
      <Animated.View style={[styles.knob, knob]} />
    </View>
  )
}

const styles = StyleSheet.create({
  hitArea: {
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 8
  },
  track: {
    height: 4,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: '#332d3c'
  },
  fill: {
    flex: 1,
    backgroundColor: '#c4a7ff',
    transformOrigin: 'left center'
  },
  knob: {
    position: 'absolute',
    left: 0,
    width: 16,
    height: 16,
    marginLeft: 8,
    borderRadius: 8,
    backgroundColor: '#f6f0ff',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 }
  }
})

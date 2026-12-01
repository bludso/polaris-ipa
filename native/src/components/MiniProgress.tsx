import { StyleSheet, View } from 'react-native'
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated'

export function MiniProgress({ position, duration }: { position: SharedValue<number>; duration: SharedValue<number> }) {
  const fill = useAnimatedStyle(() => ({
    transform: [{ scaleX: interpolate(position.value, [0, Math.max(duration.value, 1)], [0, 1]) }]
  }))

  return (
    <View style={styles.track}>
      <Animated.View style={[styles.fill, fill]} />
    </View>
  )
}

const styles = StyleSheet.create({
  track: {
    height: 2,
    marginHorizontal: 16,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: '#2d2835'
  },
  fill: {
    flex: 1,
    backgroundColor: '#c4a7ff',
    transformOrigin: 'left center'
  }
})

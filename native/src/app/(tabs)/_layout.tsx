import { Platform, StyleSheet, View } from 'react-native'
import { NativeTabs } from 'expo-router/native-tabs'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MiniPlayer, MiniPlayerContent } from '@/components/MiniPlayer'
import { selectCurrentTrack, usePlayerStore } from '@/stores/player'

const supportsNativeAccessory = Platform.OS === 'ios' && Number(Platform.Version) >= 26

export default function TabsLayout() {
  const insets = useSafeAreaInsets()
  const hasTrack = usePlayerStore((state) => Boolean(selectCurrentTrack(state)))

  return (
    <View style={styles.root}>
      <NativeTabs
        backgroundColor="#111017"
        tintColor="#c4a7ff"
        iconColor={{ default: '#827a8f', selected: '#c4a7ff' }}
        labelStyle={{ default: { color: '#827a8f', fontSize: 11, fontWeight: '600' }, selected: { color: '#d8c3ff', fontSize: 11, fontWeight: '700' } }}
      >
        <NativeTabs.BottomAccessory>
          <MiniPlayer />
        </NativeTabs.BottomAccessory>
        <NativeTabs.Trigger name="home">
          <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} md="home" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="search">
          <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf="magnifyingglass" md="search" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="library">
          <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'music.note.list', selected: 'music.note.list' }} md="library_music" />
        </NativeTabs.Trigger>
        <NativeTabs.Trigger name="profile">
          <NativeTabs.Trigger.Label>Profile</NativeTabs.Trigger.Label>
          <NativeTabs.Trigger.Icon sf={{ default: 'person', selected: 'person.fill' }} md="person" />
        </NativeTabs.Trigger>
      </NativeTabs>
      {!supportsNativeAccessory && hasTrack ? (
        <View
          pointerEvents="box-none"
          style={[
            styles.miniPlayer,
            { bottom: insets.bottom + (Platform.OS === 'android' ? 80 : 49) }
          ]}
        >
          <MiniPlayerContent />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  miniPlayer: {
    position: 'absolute',
    left: 0,
    right: 0
  }
})

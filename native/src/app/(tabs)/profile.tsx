import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Image } from 'expo-image'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { usePlayer } from '@/providers/PlayerProvider'
import { sendDeviceCommand } from '@/lib/syncClient'
import { useAuthStore } from '@/stores/auth'
import { useSyncStore } from '@/stores/sync'
import type { AccountDevice } from '@/types/music'

function deviceIcon(type: string): keyof typeof MaterialCommunityIcons.glyphMap {
  if (type === 'mobile') return 'cellphone'
  if (type === 'tablet') return 'tablet'
  if (type === 'speaker') return 'speaker'
  return 'monitor'
}

function formatPosition(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function ProfileScreen() {
  const user = useAuthStore((state) => state.user)
  const devices = useAuthStore((state) => state.devices)
  const logout = useAuthStore((state) => state.logout)
  const playback = useSyncStore((state) => state.playback)
  const { playTrackAt } = usePlayer()

  const resume = () => {
    if (playback?.currentTrack) {
      void playTrackAt(playback.currentTrack, playback.queue.length ? playback.queue : [playback.currentTrack], playback.positionMs)
    }
  }

  const signOut = () => {
    Alert.alert('Sign out?', 'Playback stops and synced data is cleared from this device.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void logout() }
    ])
  }

  const playHere = (device: AccountDevice) => {
    sendDeviceCommand('transfer', { toDeviceId: device.id })
  }

  const initial = (user?.username || 'P').charAt(0).toUpperCase()

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <Text style={styles.eyebrow}>YOUR ACCOUNT</Text>
        <Text style={styles.title}>Profile</Text>
      </View>

      <View style={styles.identity}>
        {user?.avatar ? (
          <Image source={{ uri: user.avatar }} style={styles.avatar} contentFit="cover" />
        ) : (
          <View style={[styles.avatar, styles.avatarFallback]}>
            <Text style={styles.avatarInitial}>{initial}</Text>
          </View>
        )}
        <View style={styles.identityCopy}>
          <Text style={styles.username}>{user?.username || 'Signed in'}</Text>
          <Text style={styles.memberSince}>
            {user?.createdAt ? `Member since ${new Date(user.createdAt).toLocaleDateString()}` : 'Polaris account'}
          </Text>
        </View>
      </View>

      {playback?.currentTrack ? (
        <Pressable style={styles.resumeCard} onPress={resume} accessibilityRole="button" accessibilityLabel="Resume listening">
          <View style={styles.resumeIcon}>
            <MaterialCommunityIcons name="play" size={24} color="#241432" />
          </View>
          <View style={styles.resumeCopy}>
            <Text style={styles.resumeEyebrow}>CONTINUE LISTENING</Text>
            <Text numberOfLines={1} style={styles.resumeTitle}>{playback.currentTrack.title}</Text>
            <Text numberOfLines={1} style={styles.resumeArtist}>
              {playback.currentTrack.artist} · {formatPosition(playback.positionMs)} in
            </Text>
          </View>
        </Pressable>
      ) : null}

      <Text style={styles.section}>Devices</Text>
      <View style={styles.deviceList}>
        {devices.length ? (
          devices.map((device) => (
            <View key={device.id} style={styles.deviceRow}>
              <View style={styles.deviceIcon}>
                <MaterialCommunityIcons name={deviceIcon(device.type)} size={20} color="#cbb3ef" />
              </View>
              <View style={styles.deviceCopy}>
                <Text numberOfLines={1} style={styles.deviceName}>{device.name}</Text>
                <Text style={styles.deviceMeta}>{device.type}{device.isActive ? ' · playing here' : ''}</Text>
              </View>
              {device.isActive ? (
                <View style={styles.activeBadge}>
                  <View style={styles.activeDot} />
                  <Text style={styles.activeText}>Active</Text>
                </View>
              ) : (
                <Pressable style={styles.playHere} onPress={() => playHere(device)} accessibilityRole="button" accessibilityLabel={`Play on ${device.name}`}>
                  <Text style={styles.playHereText}>Play here</Text>
                </Pressable>
              )}
            </View>
          ))
        ) : (
          <Text style={styles.noDevices}>No other devices are online. Playback transfers here automatically when you start a song.</Text>
        )}
      </View>

      <Pressable style={styles.signOut} onPress={signOut} accessibilityRole="button">
        <MaterialCommunityIcons name="logout" size={18} color="#ff9eaa" />
        <Text style={styles.signOutText}>Sign out</Text>
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  content: { paddingTop: 24, paddingBottom: 190 },
  header: { paddingHorizontal: 20 },
  eyebrow: { color: '#a98cd7', fontSize: 10, fontWeight: '800', letterSpacing: 1.7 },
  title: { color: '#f7f2fb', fontSize: 33, fontWeight: '900', letterSpacing: -1.1, marginTop: 6 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 15, paddingHorizontal: 20, paddingTop: 26 },
  avatar: { width: 68, height: 68, borderRadius: 22 },
  avatarFallback: { backgroundColor: '#2a1e3a', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#49325f' },
  avatarInitial: { color: '#e6d7ff', fontSize: 30, fontWeight: '900' },
  identityCopy: { flex: 1, gap: 4 },
  username: { color: '#f3edf8', fontSize: 20, fontWeight: '900', letterSpacing: -0.4 },
  memberSince: { color: '#81778e', fontSize: 12 },
  resumeCard: {
    marginHorizontal: 20,
    marginTop: 26,
    padding: 16,
    borderRadius: 20,
    backgroundColor: '#c4a7ff',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13
  },
  resumeIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: '#a986ee', alignItems: 'center', justifyContent: 'center' },
  resumeCopy: { flex: 1, gap: 3 },
  resumeEyebrow: { color: '#4c3567', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  resumeTitle: { color: '#21142f', fontSize: 16, fontWeight: '900' },
  resumeArtist: { color: '#4c3567', fontSize: 11, fontWeight: '700' },
  section: { color: '#b8aec4', fontSize: 12, fontWeight: '800', letterSpacing: 1.2, paddingHorizontal: 20, paddingTop: 30, paddingBottom: 10 },
  deviceList: { paddingHorizontal: 20 },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  deviceIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: '#1f1829', alignItems: 'center', justifyContent: 'center' },
  deviceCopy: { flex: 1, gap: 3 },
  deviceName: { color: '#eee7f5', fontSize: 14, fontWeight: '700' },
  deviceMeta: { color: '#807489', fontSize: 11, textTransform: 'capitalize' },
  activeBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 15, backgroundColor: '#16251f' },
  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#70d6a2' },
  activeText: { color: '#70d6a2', fontSize: 11, fontWeight: '800' },
  playHere: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 15, backgroundColor: '#30223f' },
  playHereText: { color: '#dcc7fa', fontSize: 11, fontWeight: '800' },
  noDevices: { color: '#7f728c', fontSize: 12, lineHeight: 18, paddingVertical: 8 },
  signOut: {
    marginHorizontal: 20,
    marginTop: 34,
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#3a2733',
    backgroundColor: '#1a1218',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  signOutText: { color: '#ff9eaa', fontSize: 14, fontWeight: '800' }
})

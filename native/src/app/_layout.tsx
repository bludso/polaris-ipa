import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Stack, useRouter } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { startSyncClient, stopSyncClient } from '@/lib/syncClient'
import { PlayerProvider } from '@/providers/PlayerProvider'
import { useAuthStore } from '@/stores/auth'
import { pullAll, startLibrarySync, stopLibrarySync } from '@/stores/sync'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 60_000,
      gcTime: 10 * 60_000
    }
  }
})

function AuthGate() {
  const router = useRouter()
  const status = useAuthStore((state) => state.status)
  const userId = useAuthStore((state) => state.user?.id)
  const boot = useAuthStore((state) => state.boot)

  useEffect(() => {
    void boot()
  }, [boot])

  // signed in: connect the device-sync socket and pull the account library
  useEffect(() => {
    if (status !== 'signedIn') return
    void startSyncClient()
    startLibrarySync()
    void pullAll()
    return () => {
      stopSyncClient()
      stopLibrarySync()
    }
  }, [status, userId])

  useEffect(() => {
    if (status === 'loading') return
    router.replace(status === 'signedIn' ? '/home' : '/auth')
  }, [status, router])

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color="#c4a7ff" size="large" />
        <Text style={styles.loadingText}>Waking the bench…</Text>
      </View>
    )
  }
  return null
}

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <GestureHandlerRootView style={styles.root}>
          <PlayerProvider>
            <StatusBar style="light" />
            <AuthGate />
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: '#0d0a12' },
                animation: 'slide_from_right'
              }}
            >
              <Stack.Screen name="index" />
              <Stack.Screen name="auth" />
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="player" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            </Stack>
          </PlayerProvider>
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </QueryClientProvider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  loading: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    backgroundColor: '#0d0a12',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14
  },
  loadingText: { color: '#928a9f', fontSize: 14 }
})

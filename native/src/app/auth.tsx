import { useEffect, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { apiBaseUrl, setApiBaseUrl } from '@/lib/apiConfig'
import { useAuthStore } from '@/stores/auth'

export default function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [serverUrl, setServerUrl] = useState('')
  const [serverReady, setServerReady] = useState(false)
  const [showServer, setShowServer] = useState(false)
  const busy = useAuthStore((state) => state.busy)
  const error = useAuthStore((state) => state.error)

  useEffect(() => {
    void apiBaseUrl().then((url) => {
      setServerUrl(url)
      setServerReady(true)
      setShowServer(!url)
    })
  }, [])

  const submit = async () => {
    try {
      const current = await apiBaseUrl()
      const trimmed = serverUrl.trim()
      if (trimmed && trimmed !== current) await setApiBaseUrl(trimmed)
      if (mode === 'login') await useAuthStore.getState().login(username, password)
      else await useAuthStore.getState().register(username, password)
      router.replace('/home')
    } catch {}
  }

  const canSubmit = !busy && username.trim().length >= 2 && password.length >= 4

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <View style={styles.mark}>
              <MaterialCommunityIcons name="music-clef-treble" size={34} color="#e6d7ff" />
            </View>
            <Text style={styles.name}>Polaris</Text>
            <Text style={styles.tagline}>Your music. Every screen.</Text>
          </View>

          <View style={styles.card}>
            <View style={styles.modeRow}>
              {(['login', 'register'] as const).map((item) => (
                <Pressable
                  key={item}
                  style={[styles.mode, mode === item && styles.modeActive]}
                  onPress={() => {
                    setMode(item)
                    useAuthStore.getState().setError(null)
                  }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === item }}
                >
                  <Text style={[styles.modeText, mode === item && styles.modeTextActive]}>
                    {item === 'login' ? 'Sign in' : 'Create account'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.detail}>
              {mode === 'login'
                ? 'Your account, playlists, liked songs, and playback follow you across every device.'
                : 'One account for your phone, your desktop, and everywhere Polaris runs.'}
            </Text>

            <Text style={styles.label}>Username</Text>
            <TextInput
              value={username}
              onChangeText={(value) => {
                setUsername(value)
                useAuthStore.getState().setError(null)
              }}
              placeholder="polaris"
              placeholderTextColor="#665f70"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel="Username"
            />

            <Text style={styles.label}>Password</Text>
            <TextInput
              value={password}
              onChangeText={(value) => {
                setPassword(value)
                useAuthStore.getState().setError(null)
              }}
              placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'}
              placeholderTextColor="#665f70"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              style={styles.input}
              accessibilityLabel="Password"
              onSubmitEditing={() => {
                if (canSubmit) void submit()
              }}
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable
              accessibilityRole="button"
              disabled={!canSubmit}
              onPress={() => void submit()}
              style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed, !canSubmit && styles.disabled]}
            >
              {busy ? <ActivityIndicator color="#1b1029" /> : <Text style={styles.buttonText}>{mode === 'login' ? 'Sign in' : 'Create account'}</Text>}
            </Pressable>

            <Pressable style={styles.advanced} onPress={() => setShowServer((value) => !value)} accessibilityRole="button">
              <MaterialCommunityIcons name="server" size={16} color="#8d7f9e" />
              <Text style={styles.advancedText}>{showServer ? 'Hide server settings' : 'Server settings'}</Text>
            </Pressable>

            {showServer ? (
              <>
                <Text style={styles.label}>Polaris API server</Text>
                <TextInput
                  value={serverUrl}
                  editable={serverReady}
                  onChangeText={setServerUrl}
                  placeholder="https://api.your-host.tld"
                  placeholderTextColor="#665f70"
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  style={styles.input}
                  accessibilityLabel="Polaris API server address"
                />
                <Text style={styles.serverHint}>Cloud or LAN address of your Polaris backend. Never localhost.</Text>
              </>
            ) : null}
          </View>

          <Text style={styles.footnote}>
            Credentials stay on this device in the secure keychain. Everything else syncs through your Polaris server.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0a12' },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
    paddingBottom: 48
  },
  brand: { alignItems: 'center', marginBottom: 30 },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: '#2a1e3a',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
    borderWidth: 1,
    borderColor: '#49325f'
  },
  name: { color: '#f5effb', fontSize: 34, fontWeight: '900', letterSpacing: -1.2 },
  tagline: { color: '#8e849c', fontSize: 14, marginTop: 5 },
  card: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#2b2434',
    backgroundColor: '#15111b',
    padding: 22
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    padding: 4,
    borderRadius: 14,
    backgroundColor: '#0f0c14'
  },
  mode: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11
  },
  modeActive: { backgroundColor: '#30223f' },
  modeText: { color: '#8d819a', fontSize: 13, fontWeight: '700' },
  modeTextActive: { color: '#dcc7fa' },
  detail: { color: '#8b8395', fontSize: 13, lineHeight: 20, marginTop: 14, marginBottom: 10 },
  label: { color: '#b8aec4', fontSize: 12, fontWeight: '700', marginBottom: 8, marginTop: 16 },
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#352b40',
    backgroundColor: '#0f0c14',
    color: '#f1eaf7',
    paddingHorizontal: 15,
    fontSize: 16
  },
  error: { color: '#ff9eaa', fontSize: 13, marginTop: 14, lineHeight: 18 },
  button: {
    minHeight: 54,
    borderRadius: 16,
    backgroundColor: '#c4a7ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24
  },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.4 },
  buttonText: { color: '#1b1029', fontSize: 16, fontWeight: '900' },
  advanced: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 18
  },
  advancedText: { color: '#8d7f9e', fontSize: 12, fontWeight: '700' },
  serverHint: { color: '#655e70', fontSize: 11, lineHeight: 16, marginTop: 7 },
  footnote: { color: '#655e70', fontSize: 11, lineHeight: 17, textAlign: 'center', marginTop: 22, paddingHorizontal: 20 }
})

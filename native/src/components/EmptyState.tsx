import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { StyleSheet, Text, View } from 'react-native'

export function EmptyState({ icon = 'music-note-outline', title, detail }: { icon?: string; title: string; detail: string }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.icon}>
        <MaterialCommunityIcons name={icon as never} size={30} color="#b79ae9" />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.detail}>{detail}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    paddingHorizontal: 40,
    paddingVertical: 52,
    gap: 10
  },
  icon: {
    width: 62,
    height: 62,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1b1624',
    marginBottom: 6
  },
  title: {
    color: '#eee9f5',
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center'
  },
  detail: {
    color: '#827c8d',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center'
  }
})

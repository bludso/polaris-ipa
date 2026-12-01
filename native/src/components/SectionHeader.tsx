import { StyleSheet, Text, View } from 'react-native'
import type { ReactNode } from 'react'

export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.header}>
      <Text style={styles.title}>{title}</Text>
      {action}
    </View>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 12
  },
  title: {
    color: '#f5f2fa',
    fontSize: 21,
    fontWeight: '800',
    letterSpacing: -0.4
  }
})

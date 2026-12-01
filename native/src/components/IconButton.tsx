import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons'
import { Pressable, type StyleProp, type ViewStyle } from 'react-native'
import type { ComponentProps } from 'react'

interface IconButtonProps {
  name: ComponentProps<typeof MaterialCommunityIcons>['name']
  size?: number
  color?: string
  style?: StyleProp<ViewStyle>
  onPress: () => void
  accessibilityLabel: string
  disabled?: boolean
}

export function IconButton({ name, size = 24, color = '#f4f1fa', style, onPress, accessibilityLabel, disabled }: IconButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      hitSlop={12}
      onPress={onPress}
      style={({ pressed }) => [{ opacity: pressed ? 0.55 : 1 }, style]}
    >
      <MaterialCommunityIcons name={name} size={size} color={color} />
    </Pressable>
  )
}

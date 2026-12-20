import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, radius } from '../lib/theme';

type ButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'sea' | 'sand' | 'good' | 'bad' | 'plain';
  style?: ViewStyle;
  testID?: string;
};

const tones = {
  sea: [colors.sea, colors.seaDark, '#fff'],
  sand: [colors.sand, colors.sandDark, colors.ink],
  good: [colors.good, '#22794A', '#fff'],
  bad: [colors.bad, '#A93434', '#fff'],
  plain: [colors.card, colors.line, colors.ink],
} as const;

export function Button({ label, onPress, disabled, tone = 'sea', style, testID }: ButtonProps) {
  const [bg, edge, fg] = disabled ? [colors.line, colors.locked, colors.muted] : tones[tone];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: edge, borderBottomWidth: pressed ? 2 : 5, marginTop: pressed ? 3 : 0 },
        style,
      ]}
    >
      <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

type ChoiceProps = {
  label: string;
  selected?: boolean;
  state?: 'good' | 'bad' | 'done';
  onPress: () => void;
  disabled?: boolean;
  compact?: boolean;
};

export function Choice({ label, selected, state, onPress, disabled, compact }: ChoiceProps) {
  const border = state === 'good' ? colors.good : state === 'bad' ? colors.bad : selected ? colors.sea : colors.line;
  const bg = state === 'good' ? colors.goodBg : state === 'bad' ? colors.badBg : selected ? '#E2F2F3' : colors.card;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.choice,
        compact && styles.choiceCompact,
        { borderColor: border, backgroundColor: bg, opacity: state === 'done' ? 0.35 : 1 },
      ]}
    >
      <Text style={[styles.choiceText, compact && { fontSize: 16 }]}>{label}</Text>
    </Pressable>
  );
}

export function ProgressBar({ value, color = colors.sea }: { value: number; color?: string }) {
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${Math.max(0, Math.min(1, value)) * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius,
    borderWidth: 2,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  buttonText: { fontSize: 17, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  choice: {
    borderWidth: 2,
    borderBottomWidth: 4,
    borderRadius: radius,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginVertical: 5,
  },
  choiceCompact: { paddingVertical: 10, paddingHorizontal: 12, marginVertical: 4, marginHorizontal: 4 },
  choiceText: { fontSize: 18, color: colors.ink, textAlign: 'center' },
  track: { flex: 1, height: 16, borderRadius: 8, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 8 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius,
    borderWidth: 2,
    borderColor: colors.line,
    padding: 16,
  },
});

import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import ThemedGlassView from './ThemedGlassView';
import { dismissKeyboard } from '../data/keyboard';
import { makeStyles } from '../theme/styles';
import { useColors } from '../theme/ThemeContext';
import { LIQUID_GLASS } from '../data/platform';
import { IconChevronDown } from '../icons/Icons';

type Props = {
  style?: StyleProp<ViewStyle>;
};

/**
 * Sends the keyboard away from a sheet full of fields.
 *
 * The wrapper claims the touch itself rather than leaving it to the button: the
 * control floats over a scroll view inside a bottom sheet, and a swipe that
 * starts here must not become a scroll or a sheet drag.
 */
export default function KeyboardDismissButton({ style }: Props) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel="Dismiss keyboard"
      style={[styles.hitShield, style]}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderRelease={() => dismissKeyboard()}
    >
      {LIQUID_GLASS ? (
        <ThemedGlassView style={styles.glassButton} isInteractive>
          <IconChevronDown size={20} color={colors.textPrimary} strokeWidth={2.2} />
        </ThemedGlassView>
      ) : (
        <Pressable style={styles.fallbackButton} onPress={() => dismissKeyboard()}>
          <IconChevronDown size={20} color={colors.textPrimary} strokeWidth={2.2} />
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  hitShield: {
    width: 64,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glassButton: {
    width: 52,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackButton: {
    width: 46,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.glassBorder,
    backgroundColor: c.glassFill,
    shadowColor: c.shadow,
    shadowOpacity: c.shadowOpacity,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 20,
  },
}));

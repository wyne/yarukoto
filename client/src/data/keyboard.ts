import { Keyboard } from 'react-native';

let blurEditor: (() => void) | null = null;

/**
 * Tells the app that an editor of its own has the keyboard. React Native only
 * keeps track of its TextInputs, so on its own it can't end editing there.
 */
export function editorFocused(blur: () => void) {
  blurEditor = blur;
}

export function editorBlurred(blur: () => void) {
  if (blurEditor === blur) blurEditor = null;
}

export const isEditorFocused = () => blurEditor !== null;

/** Ends editing in whichever field has it. */
export function dismissKeyboard() {
  blurEditor?.();
  Keyboard.dismiss();
}

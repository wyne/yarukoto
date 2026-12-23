import type { NoteRun } from '../../data/noteDocument';

export type Action = 'focus' | 'blur' | 'photo' | 'bold' | 'italic' | 'undo' | 'redo';
export interface EditorHandle {
  performAction: (action: Action) => void;
}
export interface EditorProps {
  initialRuns: NoteRun[];
  allowPhotos: boolean;
  onRunsChange: (runs: NoteRun[]) => void;
  ink: string;
  accent: string;
  onEditorFocus: (focused: boolean) => void;
  onPhotoError: () => void;
  /** A link was clicked to open it. `word` is the unbroken text around the click. */
  onOpenLink: (origin: number, word: string) => void;
  onOpenPhoto: (id: string) => void;
}

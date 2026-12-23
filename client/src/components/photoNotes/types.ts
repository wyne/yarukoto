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
  /** Web only: a link was clicked with ⌘ or Ctrl held. */
  onOpenLink: (origin: number) => void;
}

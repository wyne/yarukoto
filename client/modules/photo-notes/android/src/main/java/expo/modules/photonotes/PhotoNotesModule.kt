package expo.modules.photonotes

import android.graphics.Color
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PhotoNotesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhotoNotes")
    View(PhotoNotesView::class) {
      Events("onEditorHeight", "onEditorFocus", "onOpenLink", "onPhotoError", "onRunsChange")
      Prop("initialRuns") { view: PhotoNotesView, runs: List<NoteRun> -> view.seed(runs) }
      Prop("allowPhotos") { view: PhotoNotesView, enabled: Boolean -> view.allowPhotos = enabled }
      Prop("ink") { view: PhotoNotesView, color: Color -> view.editor.setTextColor(color.toArgb()) }
      Prop("accent") { view: PhotoNotesView, color: Color ->
        view.editor.highlightColor = (color.toArgb() and 0xffffff) or 0x44000000
      }
      AsyncFunction("performAction") { view: PhotoNotesView, action: String -> view.performAction(action) }
    }
  }
}

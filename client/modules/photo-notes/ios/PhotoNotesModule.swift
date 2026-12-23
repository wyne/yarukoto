import ExpoModulesCore

public final class PhotoNotesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PhotoNotes")
    View(PhotoNotesView.self) {
      Events("onEditorFocus", "onEditorHeight", "onOpenLink", "onPhotoError", "onRunsChange")
      Prop("initialRuns") { (view: PhotoNotesView, runs: [NoteRun]) in view.seed(runs) }
      Prop("allowPhotos") { (view: PhotoNotesView, enabled: Bool) in view.allowPhotos = enabled }
      Prop("ink") { (view: PhotoNotesView, color: UIColor) in view.ink = color }
      Prop("accent") { (view: PhotoNotesView, color: UIColor) in view.editor.tintColor = color }
      AsyncFunction("performAction") { (view: PhotoNotesView, action: String) in view.performAction(action) }
    }
  }
}

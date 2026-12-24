import ExpoModulesCore
import UIKit

private final class PhotoExportException: Exception, @unchecked Sendable {
  override var reason: String { "The photo could not be exported" }
}

public final class PhotoNotesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PhotoNotes")
    // The Mac asks where to save. A phone offers its share sheet, which can add
    // to Photos, save to Files or send the photo on.
    AsyncFunction("exportPhoto") { (jpeg: String, name: String) in
      guard let data = Data(base64Encoded: jpeg),
            let presenter = self.appContext?.utilities?.currentViewController() else {
        throw PhotoExportException()
      }
      let folder = FileManager.default.temporaryDirectory.appendingPathComponent("photo-export", isDirectory: true)
      try? FileManager.default.removeItem(at: folder)
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      let file = folder.appendingPathComponent(name)
      try data.write(to: file)
      if ProcessInfo.processInfo.isMacCatalystApp {
        presenter.present(UIDocumentPickerViewController(forExporting: [file], asCopy: true), animated: true)
        return
      }
      let share = UIActivityViewController(activityItems: [file], applicationActivities: nil)
      share.popoverPresentationController?.sourceView = presenter.view
      share.popoverPresentationController?.sourceRect = CGRect(
        x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 40, width: 0, height: 0)
      presenter.present(share, animated: true)
    }.runOnQueue(.main)

    View(PhotoNotesView.self) {
      Events("onEditorFocus", "onEditorHeight", "onOpenLink", "onOpenPhoto", "onPhotoError", "onRunsChange")
      Prop("initialRuns") { (view: PhotoNotesView, runs: [NoteRun]) in view.seed(runs) }
      Prop("allowPhotos") { (view: PhotoNotesView, enabled: Bool) in view.allowPhotos = enabled }
      Prop("ink") { (view: PhotoNotesView, color: UIColor) in view.ink = color }
      Prop("accent") { (view: PhotoNotesView, color: UIColor) in view.editor.tintColor = color }
      AsyncFunction("performAction") { (view: PhotoNotesView, action: String) in view.performAction(action) }
    }
  }
}

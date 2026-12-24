package expo.modules.photonotes

import android.graphics.Color
import android.util.Base64
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.CreateDocument
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

class PhotoNotesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhotoNotes")
    AsyncFunction("exportPhoto") { jpeg: String, name: String ->
      val activity = appContext.currentActivity as? ComponentActivity ?: throw Exceptions.MissingActivity()
      val bytes = Base64.decode(jpeg, Base64.DEFAULT)
      var launcher: ActivityResultLauncher<String>? = null
      launcher = activity.activityResultRegistry.register(
        "photo-export-" + UUID.randomUUID(), CreateDocument("image/jpeg")
      ) { uri ->
        launcher?.unregister()
        if (uri != null) Thread {
          runCatching { activity.contentResolver.openOutputStream(uri)?.use { it.write(bytes) } }
        }.start()
      }
      launcher.launch(name)
    }.runOnQueue(Queues.MAIN)

    View(PhotoNotesView::class) {
      Events("onEditorHeight", "onEditorFocus", "onOpenLink", "onOpenPhoto", "onPhotoError", "onRunsChange")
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

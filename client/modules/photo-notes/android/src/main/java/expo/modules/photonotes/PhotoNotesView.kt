package expo.modules.photonotes

import android.content.Context
import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.BitmapDrawable
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.text.InputType
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ImageSpan
import android.text.style.StyleSpan
import android.text.style.StrikethroughSpan
import android.text.style.RelativeSizeSpan
import android.text.style.TypefaceSpan
import android.text.style.UnderlineSpan
import android.util.Base64
import java.io.ByteArrayOutputStream
import android.view.Gravity
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.inputmethod.InputMethodManager
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.appcompat.widget.AppCompatEditText
import androidx.core.view.ViewCompat
import androidx.core.widget.doAfterTextChanged
import androidx.core.widget.doBeforeTextChanged
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.UUID
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class NoteRun : Record {
  @Field var text: String = ""
  @Field var photoId: String = ""
  @Field var jpeg: String = ""
  @Field var origin: Int = 0
  @Field var bold: Boolean = false
  @Field var italic: Boolean = false
  @Field var strike: Boolean = false
  @Field var code: Boolean = false
  @Field var heading: Int = 0
  @Field var link: Boolean = false
}

private class Photo(val id: String, val bitmap: Bitmap, var newJPEG: String? = null)
private class Origin(val index: Int)

private const val PHOTO_MARGIN = 8f

// A photo takes the full width of its line, so words before it end on the line
// above and words after it start on the line below, however narrow it is.
private class PhotoDrawable(resources: Resources, bitmap: Bitmap, lineWidth: Int) : BitmapDrawable(resources, bitmap) {
  private val density = resources.displayMetrics.density
  private val margin = PHOTO_MARGIN * density
  private val scale = min(1f, min(lineWidth.toFloat() / bitmap.width, 320 * density / bitmap.height))
  val photoWidth = max(1, (bitmap.width * scale).roundToInt())
  private val photoHeight = max(1, (bitmap.height * scale).roundToInt())
  private val outline = Path().apply {
    val radius = 8 * density
    addRoundRect(0f, margin, photoWidth.toFloat(), margin + photoHeight, radius, radius, Path.Direction.CW)
  }

  init {
    setBounds(0, 0, lineWidth, photoHeight + (2 * margin).roundToInt())
  }

  override fun draw(canvas: Canvas) {
    canvas.save()
    canvas.clipPath(outline)
    canvas.drawBitmap(bitmap, null, RectF(0f, margin, photoWidth.toFloat(), margin + photoHeight), paint)
    canvas.restore()
  }
}

class PhotoNotesView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  override val shouldUseAndroidLayout = true
  val editor: AppCompatEditText = object : AppCompatEditText(context) {
    override fun onTextContextMenuItem(id: Int): Boolean {
      when (id) {
        android.R.id.undo -> return restore(undo, redo)
        android.R.id.redo -> return restore(redo, undo)
        android.R.id.paste -> if (!allowPhotos) return super.onTextContextMenuItem(android.R.id.pasteAsPlainText)
      }
      return super.onTextContextMenuItem(id)
    }

    // A quick tap on a photo opens it, and on a link too until editing starts.
    // Cancelling the press then keeps the text field from taking focus.
    override fun onTouchEvent(event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          tappedPhoto = photoAt(event.x, event.y)
          tapped = if (hasFocus()) null else linkAt(event.x, event.y)
          downX = event.x
          downY = event.y
        }
        MotionEvent.ACTION_MOVE -> {
          val slop = ViewConfiguration.get(context).scaledTouchSlop
          if (abs(event.x - downX) > slop || abs(event.y - downY) > slop) {
            tapped = null
            tappedPhoto = null
          }
        }
        MotionEvent.ACTION_UP -> {
          val link = tapped
          val photo = tappedPhoto
          tapped = null
          tappedPhoto = null
          if ((link != null || photo != null) && event.eventTime - event.downTime < ViewConfiguration.getLongPressTimeout()) {
            val cancel = MotionEvent.obtain(event).apply { action = MotionEvent.ACTION_CANCEL }
            super.onTouchEvent(cancel)
            cancel.recycle()
            if (photo != null) onOpenPhoto(mapOf("id" to photo)) else if (link != null) onOpenLink(link)
            return true
          }
        }
        MotionEvent.ACTION_CANCEL -> {
          tapped = null
          tappedPhoto = null
        }
      }
      return super.onTouchEvent(event)
    }
  }
  private var links = emptySet<Int>()
  private var tapped: Map<String, Any>? = null
  private var tappedPhoto: String? = null
  private var downX = 0f
  private var downY = 0f
  private val onOpenLink by EventDispatcher()
  private val onOpenPhoto by EventDispatcher()
  private val onEditorFocus by EventDispatcher()
  private val onEditorHeight by EventDispatcher()
  private val onPhotoError by EventDispatcher()
  private val onRunsChange by EventDispatcher()
  var allowPhotos = false
    set(value) {
      if (field == value) return
      field = value
      if (!isAttachedToWindow) return
      if (value) registerPhotos() else unregisterPhotos()
    }
  private var seeding = false
  private data class Snapshot(val text: SpannableStringBuilder, val start: Int, val end: Int)
  private val undo = ArrayDeque<Snapshot>()
  private val redo = ArrayDeque<Snapshot>()
  private var lastEdit = 0L
  private var nextInsertion = -1
  private val density = resources.displayMetrics.density
  private var lastHeight = 0
  private var picker: ActivityResultLauncher<PickVisualMediaRequest>? = null
  private val pickerKey = "photo-notes-" + UUID.randomUUID()
  private val input = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
  init {
    editor.background = null
    editor.textSize = 16f
    editor.gravity = Gravity.TOP or Gravity.START
    editor.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or
      InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT
    editor.hint = "Add notes…"
    editor.setPadding(0, (8 * density).toInt(), 0, (8 * density).toInt())
    // As tall as the box it sits in, so a tap below a short note still starts editing.
    editor.minHeight = (100 * density).toInt()
    editor.isSaveEnabled = false
    editor.setOnFocusChangeListener { _, focused -> onEditorFocus(mapOf("focused" to focused)) }
    editor.doBeforeTextChanged { _, start, count, after ->
      if (!seeding) {
        val now = SystemClock.uptimeMillis()
        val typing = count == 0 && after == 1
        if (!typing || start != nextInsertion || now - lastEdit > 700) remember()
        nextInsertion = if (typing) start + after else -1
        lastEdit = now
      }
    }
    editor.doAfterTextChanged {
      refreshPhotos()
      if (!seeding) reportEdit()
    }
    editor.addOnLayoutChangeListener { _, left, _, right, _, oldLeft, _, oldRight, _ ->
      if (right - left != oldRight - oldLeft) refreshPhotos()
      reportHeight()
    }
    addView(editor, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))

  }

  // Android's built-in undo restores characters without their spans. Preserve
  // link origins and formatting edits, excluding selection and IME spans.
  private fun snapshot(): Snapshot {
    val source = editor.editableText
    val copy = SpannableStringBuilder(source.toString())
    for (mark in source.getSpans(0, source.length, Any::class.java)) {
      if (source.getSpanFlags(mark) and Spanned.SPAN_COMPOSING != 0) continue
      if (mark is Photo || mark is Origin || mark is StyleSpan || mark is TypefaceSpan || mark is StrikethroughSpan ||
        mark is RelativeSizeSpan || mark is UnderlineSpan) {
        copy.setSpan(mark, source.getSpanStart(mark), source.getSpanEnd(mark), source.getSpanFlags(mark))
      }
    }
    return Snapshot(copy, editor.selectionStart.coerceAtLeast(0), editor.selectionEnd.coerceAtLeast(0))
  }

  private fun remember() {
    undo.addLast(snapshot())
    if (undo.size > 50) undo.removeFirst()
    redo.clear()
    nextInsertion = -1
  }

  private fun restore(from: ArrayDeque<Snapshot>, to: ArrayDeque<Snapshot>): Boolean {
    val saved = from.removeLastOrNull() ?: return false
    to.addLast(snapshot())
    nextInsertion = -1
    seeding = true
    editor.setText(saved.text)
    editor.setSelection(saved.start, saved.end)
    seeding = false
    reportEdit()
    return true
  }

  private fun enablePhotoInput() {
    ViewCompat.setOnReceiveContentListener(editor, arrayOf("image/*")) { _, payload ->
      val parts = payload.partition { it.uri?.scheme == "content" }
      val accepted = parts.first
      if (allowPhotos && accepted != null) {
        val clip = accepted.clip
        importPhotos((0 until clip.itemCount).map { clip.getItemAt(it).uri }, accepted)
      }
      parts.second
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (allowPhotos) registerPhotos()
  }

  private fun registerPhotos() {
    enablePhotoInput()
    val activity = appContext.currentActivity as? ComponentActivity ?: return
    picker = activity.activityResultRegistry.register(pickerKey, PickMultipleVisualMedia(10)) { uris ->
      if (allowPhotos && uris.isNotEmpty()) importPhotos(uris)
    }
  }

  private fun unregisterPhotos() {
    ViewCompat.setOnReceiveContentListener(editor, null, null)
    picker?.unregister()
    picker = null
  }

  override fun onDetachedFromWindow() {
    unregisterPhotos()
    super.onDetachedFromWindow()
  }

  fun seed(runs: List<NoteRun>) {
    undo.clear()
    redo.clear()
    nextInsertion = -1
    val text = SpannableStringBuilder()
    links = runs.filter { it.link }.map { it.origin }.toSet()
    for (run in runs) {
      if (run.photoId.isNotEmpty() && run.jpeg.isNotEmpty()) {
        val data = Base64.decode(run.jpeg, Base64.DEFAULT)
        val image = BitmapFactory.decodeByteArray(data, 0, data.size)
        if (image != null) {
          appendPhoto(text, Photo(run.photoId, image))
          continue
        }
      }
      if (run.text.isEmpty()) continue
      val from = text.length
      text.append(run.text)
      fun span(value: Any) = text.setSpan(value, from, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      if (run.origin != 0) span(Origin(run.origin))
      if (run.bold) span(StyleSpan(Typeface.BOLD))
      if (run.italic) span(StyleSpan(Typeface.ITALIC))
      if (run.strike) span(StrikethroughSpan())
      if (run.code) span(TypefaceSpan("monospace"))
      if (run.link) span(UnderlineSpan())
      if (run.heading > 0) span(RelativeSizeSpan(1f + max(2, 10 - run.heading * 2) / 16f))
    }
    seeding = true
    editor.setText(text)
    editor.setSelection(text.length)
    seeding = false
  }

  private fun reportEdit() {
    val text = editor.text ?: return
    val runs = mutableListOf<Map<String, Any>>()
    var from = 0
    while (from < text.length) {
      val to = text.nextSpanTransition(from, text.length, Any::class.java)
      val spans = text.getSpans(from, to, Any::class.java)
      val photo = spans.filterIsInstance<Photo>().firstOrNull()
      if (photo != null) {
        val run = mutableMapOf<String, Any>("text" to "", "photoId" to photo.id)
        photo.newJPEG?.let { run["jpeg"] = it }
        photo.newJPEG = null
        runs.add(run)
        from = to
        continue
      }
      val style = spans.filterIsInstance<StyleSpan>().fold(0) { flags, span -> flags or span.style }
      runs.add(mapOf(
        "text" to text.subSequence(from, to).toString(),
        "origin" to (spans.filterIsInstance<Origin>().firstOrNull()?.index ?: 0),
        "bold" to (style and Typeface.BOLD != 0),
        "italic" to (style and Typeface.ITALIC != 0),
        "strike" to spans.any { it is StrikethroughSpan },
        "code" to spans.any { it is TypefaceSpan && it.family == "monospace" }
      ))
      from = to
    }
    onRunsChange(mapOf("runs" to runs))
  }

  private fun linkAt(viewX: Float, viewY: Float): Map<String, Any>? {
    val text = editor.text ?: return null
    val layout = editor.layout ?: return null
    val x = viewX - editor.totalPaddingLeft + editor.scrollX
    val y = viewY - editor.totalPaddingTop + editor.scrollY
    if (y < 0 || y > layout.height) return null
    val line = layout.getLineForVertical(y.toInt())
    if (x < layout.getLineLeft(line) || x > layout.getLineRight(line)) return null
    // The nearest gap between letters may be on either side of the one tapped.
    val gap = layout.getOffsetForHorizontal(line, x)
    val index = if (gap > layout.getLineStart(line) && x < layout.getPrimaryHorizontal(gap)) gap - 1 else gap
    if (index >= text.length) return null
    val origin = text.getSpans(index, index + 1, Origin::class.java).firstOrNull { it.index in links } ?: return null
    var from = index
    var to = index
    while (from > 0 && !breaksWord(text[from - 1])) from--
    while (to < text.length && !breaksWord(text[to])) to++
    return mapOf("origin" to origin.index, "word" to text.substring(from, to))
  }

  // The blank space beside a photo is for placing the caret.
  private fun photoAt(viewX: Float, viewY: Float): String? {
    val text = editor.text ?: return null
    val layout = editor.layout ?: return null
    val x = viewX - editor.totalPaddingLeft + editor.scrollX
    val y = viewY - editor.totalPaddingTop + editor.scrollY
    if (x < 0 || y < 0 || y > layout.height) return null
    val line = layout.getLineForVertical(y.toInt())
    val photo = text.getSpans(layout.getLineStart(line), layout.getLineEnd(line), Photo::class.java)
      .firstOrNull { layout.getLineForOffset(text.getSpanStart(it)) == line } ?: return null
    val at = text.getSpanStart(photo)
    val drawable = text.getSpans(at, at + 1, ImageSpan::class.java).firstOrNull()?.drawable as? PhotoDrawable
    return if (drawable != null && x <= drawable.photoWidth) photo.id else null
  }

  private fun breaksWord(char: Char) = char.isWhitespace() || char == '\uFFFC'

  private fun reportHeight() {
    val layout = editor.layout ?: return
    val height = layout.height + editor.paddingTop + editor.paddingBottom
    if (lastHeight != height) {
      lastHeight = height
      onEditorHeight(mapOf("height" to height / density))
    }
  }

  private fun refreshPhotos() {
    val text = editor.text ?: return
    if (editor.width > 0) {
      for (photo in text.getSpans(0, text.length, Photo::class.java)) {
        val index = text.getSpanStart(photo)
        val old = text.getSpans(index, index + 1, ImageSpan::class.java).firstOrNull()
        if (old?.drawable?.bounds?.width() != editor.width) {
          if (old != null) text.removeSpan(old)
          text.setSpan(ImageSpan(PhotoDrawable(resources, photo.bitmap, editor.width)), index, index + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
      }
    }
    editor.post { reportHeight() }
  }

  private fun decode(uri: Uri): Bitmap? {
    val resolver = context.contentResolver
    if (Build.VERSION.SDK_INT >= 28) {
      return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val size = info.size
        val factor = min(1f, 1600f / max(size.width, size.height))
        decoder.setTargetSize(max(1, (size.width * factor).toInt()), max(1, (size.height * factor).toInt()))
      }
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (max(options.outWidth, options.outHeight) / options.inSampleSize > 1600) options.inSampleSize *= 2
    return resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
  }

  private fun appendPhoto(text: SpannableStringBuilder, photo: Photo) {
    text.append('\uFFFC')
    text.setSpan(photo, text.length - 1, text.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
  }

  private fun importPhotos(uris: List<Uri>, permission: Any? = null) {
    val text = editor.text ?: return
    val start = min(editor.selectionStart, editor.selectionEnd).coerceAtLeast(0)
    val end = max(editor.selectionStart, editor.selectionEnd).coerceAtLeast(start)
    // Keep the insertion point attached to the editable while the user types.
    val anchor = Any()
    text.setSpan(anchor, start, end, Spanned.SPAN_MARK_MARK)
    Thread {
      val images = uris.take(10).mapNotNull { uri ->
        runCatching {
          val image = decode(uri) ?: return@runCatching null
          val stream = ByteArrayOutputStream()
          if (!image.compress(Bitmap.CompressFormat.JPEG, 82, stream) || stream.size() > 2 * 1024 * 1024) return@runCatching null
          Photo(UUID.randomUUID().toString(), image, Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP))
        }.getOrNull()
      }
      post {
        // Keep the incoming grant alive until after the last read.
        if (Build.VERSION.SDK_INT >= 28) java.lang.ref.Reference.reachabilityFence(permission)
        val from = text.getSpanStart(anchor)
        val to = text.getSpanEnd(anchor)
        text.removeSpan(anchor)
        if (!allowPhotos || !isAttachedToWindow || from < 0 || editor.text !== text) return@post
        if (images.size != uris.size) onPhotoError(emptyMap())
        if (images.isEmpty()) return@post
        val inserted = SpannableStringBuilder()
        if (from > 0 && text[from - 1] != '\n') inserted.append('\n')
        for (image in images) {
          appendPhoto(inserted, image)
          inserted.append('\n')
        }
        editor.beginBatchEdit()
        text.replace(from, to, inserted)
        editor.setSelection(from + inserted.length)
        editor.endBatchEdit()
        editor.requestFocus()
      }
    }.start()
  }

  private fun toggleStyle(style: Int) {
    editor.requestFocus()
    val text = editor.text ?: return
    val start = min(editor.selectionStart, editor.selectionEnd)
    val end = max(editor.selectionStart, editor.selectionEnd)
    if (start < 0 || end < 0) return
    if (start != end) remember()
    val spans = text.getSpans(start, end, StyleSpan::class.java).filter { it.style == style }
    val formatted = spans.any { text.getSpanStart(it) <= start && text.getSpanEnd(it) >= end }
    for (span in spans) {
      val a = text.getSpanStart(span)
      val b = text.getSpanEnd(span)
      text.removeSpan(span)
      if (a < start) text.setSpan(StyleSpan(style), a, start, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      if (b > end) text.setSpan(StyleSpan(style), end, b, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    if (!formatted) text.setSpan(StyleSpan(style), start, end, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    reportEdit()
  }

  fun performAction(action: String) {
    when (action) {
      "focus" -> {
        editor.requestFocus()
        editor.setSelection(editor.length())
        input.showSoftInput(editor, InputMethodManager.SHOW_IMPLICIT)
      }
      "blur" -> if (editor.hasFocus()) {
        input.hideSoftInputFromWindow(editor.windowToken, 0)
        editor.clearFocus()
      }
      "photo" -> if (allowPhotos) picker?.launch(PickVisualMediaRequest(PickVisualMedia.ImageOnly))
      "bold" -> toggleStyle(Typeface.BOLD)
      "italic" -> toggleStyle(Typeface.ITALIC)
      "undo" -> editor.onTextContextMenuItem(android.R.id.undo)
      "redo" -> editor.onTextContextMenuItem(android.R.id.redo)
    }
  }
}

import ExpoModulesCore
import PhotosUI
import UIKit.UIGestureRecognizerSubclass
import UniformTypeIdentifiers

struct NoteRun: Record {
  @Field var text: String = ""
  @Field var photoId: String = ""
  @Field var jpeg: String = ""
  @Field var origin: Int = 0
  @Field var bold: Bool = false
  @Field var italic: Bool = false
  @Field var strike: Bool = false
  @Field var code: Bool = false
  @Field var heading: Int = 0
  @Field var link: Bool = false
}

private let isMac = ProcessInfo.processInfo.isMacCatalystApp
private let noteOrigin = NSAttributedString.Key("YarukotoNoteOrigin")
private let noteCode = NSAttributedString.Key("YarukotoNoteCode")

private let photoMargin: CGFloat = 8

// Each attachment participates in the same text selection, drag and undo history as a letter.
private final class PhotoAttachment: NSTextAttachment {
  var photoId = UUID().uuidString.lowercased()
  var newJPEG: String?
  private var drawn: UIImage?

  // A photo takes the full width of its line, so words before it end on the
  // line above and words after it start on the line below, however narrow the
  // photo is. Room is left at the edge for the caret.
  override func attachmentBounds(
    for textContainer: NSTextContainer?, proposedLineFragment line: CGRect,
    glyphPosition: CGPoint, characterIndex: Int
  ) -> CGRect {
    guard let size = image?.size, size.width > 0, size.height > 0 else { return .zero }
    let width = max(1, floor(line.width - 2 * (textContainer?.lineFragmentPadding ?? 0)) - 2)
    return CGRect(x: 0, y: 0, width: width, height: photoSize(width: width).height + 2 * photoMargin)
  }

  func photoSize(width: CGFloat) -> CGSize {
    guard let size = image?.size, size.width > 0, size.height > 0 else { return .zero }
    let scale = min(width / size.width, 320 / size.height, 1)
    return CGSize(width: max(1, floor(size.width * scale)), height: max(1, floor(size.height * scale)))
  }

  override func image(
    forBounds bounds: CGRect, textContainer: NSTextContainer?, characterIndex: Int
  ) -> UIImage? {
    guard let image, bounds.width > 0, bounds.height > 0 else { return nil }
    if let drawn, drawn.size == bounds.size { return drawn }
    let frame = CGRect(origin: CGPoint(x: 0, y: photoMargin), size: photoSize(width: bounds.width))
    drawn = UIGraphicsImageRenderer(size: bounds.size).image { _ in
      UIBezierPath(roundedRect: frame, cornerRadius: 8).addClip()
      image.draw(in: frame)
    }
    return drawn
  }
}

// A tap has no time limit of its own. Giving up lets a long press on a link
// select it, as it does on any other word, and one on a photo lift it.
private final class LinkTap: UITapGestureRecognizer {
  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    super.touchesBegan(touches, with: event)
    perform(#selector(giveUp), with: nil, afterDelay: 0.4)
  }

  override func reset() {
    super.reset()
    NSObject.cancelPreviousPerformRequests(withTarget: self)
  }

  @objc private func giveUp() {
    if state == .possible { state = .failed }
  }
}

final class PhotoNotesView: ExpoView, UITextViewDelegate, UITextPasteDelegate, PHPickerViewControllerDelegate, UIGestureRecognizerDelegate {
  let onEditorFocus = EventDispatcher()
  let onEditorHeight = EventDispatcher()
  let onOpenLink = EventDispatcher()
  let onOpenPhoto = EventDispatcher()
  let onPhotoError = EventDispatcher()
  let onRunsChange = EventDispatcher()
  let editor = UITextView(usingTextLayoutManager: false)
  var allowPhotos = false
  var ink: UIColor = .label {
    didSet {
      editor.textColor = ink
      updateTypingAttributes()
    }
  }
  private var lastHeight: CGFloat = 0
  private let placeholder = UILabel()
  private var moving: (index: Int, frame: CGRect, origin: CGPoint)?
  private let preview = UIImageView()
  private var links: Set<Int> = []
  private var tapped: [String: Any]?
  private var tappedPhoto: String?
  private let linkTap = LinkTap()
  private let lift = UILongPressGestureRecognizer()
  private let insertionLine = UIView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    editor.backgroundColor = .clear
    editor.font = .preferredFont(forTextStyle: .body)
    editor.adjustsFontForContentSizeCategory = true
    editor.textContainer.lineFragmentPadding = 0
    editor.isScrollEnabled = false
    editor.allowsEditingTextAttributes = true
    editor.accessibilityLabel = "Task notes"
    editor.delegate = self
    editor.pasteDelegate = self
    placeholder.text = "Add notes…"
    placeholder.font = editor.font
    placeholder.adjustsFontForContentSizeCategory = true
    placeholder.textColor = .placeholderText
    editor.addSubview(placeholder)
    addSubview(editor)

    // The default text drag lifts an existing selection. A photo should lift
    // directly on mouse down, leaving normal text selection everywhere else.
    lift.addTarget(self, action: #selector(dragPhoto))
    lift.minimumPressDuration = isMac ? 0 : 0.4
    lift.delegate = self
    editor.addGestureRecognizer(lift)
    linkTap.addTarget(self, action: #selector(openTapped))
    linkTap.delegate = self
    editor.addGestureRecognizer(linkTap)
    preview.alpha = 0.72
    preview.contentMode = .scaleAspectFit
    insertionLine.isUserInteractionEnabled = false
  }

  func seed(_ runs: [NoteRun]) {
    let text = NSMutableAttributedString()
    let body = UIFont.preferredFont(forTextStyle: .body)
    links = Set(runs.filter { $0.link }.map { $0.origin })
    for run in runs {
      if !run.photoId.isEmpty, let data = Data(base64Encoded: run.jpeg), let image = UIImage(data: data) {
        let photo = PhotoAttachment()
        photo.photoId = run.photoId
        photo.image = image
        text.append(photoText(photo, leadingBreak: false, trailingBreak: false))
        continue
      }
      let size = body.pointSize + (run.heading > 0 ? CGFloat(max(2, 10 - run.heading * 2)) : 0)
      let base = run.code ? UIFont.monospacedSystemFont(ofSize: size, weight: .regular) : body.withSize(size)
      var traits = base.fontDescriptor.symbolicTraits
      if run.bold { traits.insert(.traitBold) }
      if run.italic { traits.insert(.traitItalic) }
      let font = base.fontDescriptor.withSymbolicTraits(traits).map { UIFont(descriptor: $0, size: size) } ?? base
      var attrs: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: ink]
      if run.origin != 0 { attrs[noteOrigin] = run.origin }
      if run.code { attrs[noteCode] = true }
      if run.link { attrs[.underlineStyle] = NSUnderlineStyle.single.rawValue }
      if run.strike { attrs[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
      text.append(NSAttributedString(string: run.text, attributes: attrs))
    }
    editor.attributedText = text
    editor.undoManager?.removeAllActions(withTarget: editor)
    if text.length == 0 { editor.typingAttributes = [.font: body, .foregroundColor: ink] }
    editor.selectedRange = NSRange(location: text.length, length: 0)
    updateTypingAttributes()
    setNeedsLayout()
  }

  private func reportEdit() {
    let text = editor.textStorage
    var runs: [[String: Any]] = []
    text.enumerateAttributes(in: NSRange(location: 0, length: text.length)) { attrs, range, _ in
      if let photo = attrs[.attachment] as? PhotoAttachment {
        var run: [String: Any] = ["text": "", "photoId": photo.photoId]
        if let jpeg = photo.newJPEG {
          run["jpeg"] = jpeg
          photo.newJPEG = nil
        }
        runs.append(run)
        return
      }
      let traits = (attrs[.font] as? UIFont)?.fontDescriptor.symbolicTraits
      runs.append([
        "text": (text.string as NSString).substring(with: range),
        "origin": attrs[noteOrigin] as? Int ?? 0,
        "bold": traits?.contains(.traitBold) ?? false,
        "italic": traits?.contains(.traitItalic) ?? false,
        "strike": (attrs[.strikethroughStyle] as? Int ?? 0) != 0,
        "code": attrs[noteCode] as? Bool ?? false
      ])
    }
    onRunsChange(["runs": runs])
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    editor.frame = bounds
    placeholder.sizeToFit()
    placeholder.frame.origin = CGPoint(x: 0, y: editor.textContainerInset.top)
    measureText()
  }

  private func measureText() {
    placeholder.isHidden = editor.hasText
    guard bounds.width > 0 else { return }
    let height = ceil(editor.sizeThatFits(CGSize(width: bounds.width, height: .greatestFiniteMagnitude)).height)
    if lastHeight != height {
      lastHeight = height
      onEditorHeight(["height": height])
    }
  }

  // A bare line break pasted alongside an attachment can seed the next
  // keystroke with UIKit's default black, even when the app is in dark mode.
  private func updateTypingAttributes() {
    let range = editor.selectedRange
    guard range.location != NSNotFound, editor.markedTextRange == nil else { return }
    var attributes = editor.typingAttributes
    // UIKit inherits the font but drops custom attributes during insertion.
    // Keep a link's destination and the original Markdown around edited text.
    let text = editor.textStorage
    if text.length > 0 && range.location <= text.length {
      let atStart = range.location == 0 || (text.string as NSString).character(at: range.location - 1) == 10
      let index = range.length > 0 || atStart ? range.location : range.location - 1
      let context = index < text.length ? text.attributes(at: index, effectiveRange: nil) : [:]
      let afterLink = context[.underlineStyle] != nil && range.location > index &&
        (range.location == text.length || text.attribute(.underlineStyle, at: range.location, effectiveRange: nil) == nil)
      attributes[noteOrigin] = afterLink ? nil : context[noteOrigin]
      attributes[noteCode] = context[noteCode]
      if afterLink { attributes.removeValue(forKey: .underlineStyle) }
    }
    attributes.removeValue(forKey: .attachment)
    attributes[.foregroundColor] = ink
    if !(editor.typingAttributes as NSDictionary).isEqual(to: attributes) {
      editor.typingAttributes = attributes
    }
  }

  func textViewDidChangeSelection(_ textView: UITextView) { updateTypingAttributes() }
  func textViewDidChange(_ textView: UITextView) {
    updateTypingAttributes()
    measureText()
    reportEdit()
  }
  func textViewDidBeginEditing(_ textView: UITextView) { onEditorFocus(["focused": true]) }
  func textViewDidEndEditing(_ textView: UITextView) { onEditorFocus(["focused": false]) }

  func performAction(_ action: String) {
    switch action {
    case "focus":
      editor.becomeFirstResponder()
      editor.selectedRange = NSRange(location: editor.textStorage.length, length: 0)
    case "blur": editor.resignFirstResponder()
    case "bold":
      editor.becomeFirstResponder()
      editor.toggleBoldface(nil)
      reportEdit()
    case "italic":
      editor.becomeFirstResponder()
      editor.toggleItalics(nil)
      reportEdit()
    case "undo": editor.undoManager?.undo(); reportEdit()
    case "redo": editor.undoManager?.redo(); reportEdit()
    case "photo":
      guard allowPhotos else { return }
      var config = PHPickerConfiguration()
      config.filter = .images
      config.selectionLimit = 10
      config.selection = .ordered
      let picker = PHPickerViewController(configuration: config)
      picker.delegate = self
      appContext?.utilities?.currentViewController()?.present(picker, animated: true)
    default: break
    }
    measureText()
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true) { [weak self] in
      guard let self, self.window != nil, !results.isEmpty else { return }
      self.editor.becomeFirstResponder()
      self.editor.paste(itemProviders: results.map(\.itemProvider))
    }
  }

  // UIKit tracks the destination and combines providers in order for drops, pastes and picks.
  func textPasteConfigurationSupporting(_ supporting: UITextPasteConfigurationSupporting, transform item: UITextPasteItem) {
    let provider = item.itemProvider
    // Import text without arbitrary attachments from rich clipboards.
    // Spreadsheets and documents add a picture of the text they copy.
    let has = { (type: UTType) in provider.hasItemConformingToTypeIdentifier(type.identifier) }
    let isDocument = has(.plainText) && (has(.rtf) || has(.html))
    if !allowPhotos || isDocument || !has(.image) {
      guard provider.canLoadObject(ofClass: NSString.self) else { item.setNoResult(); return }
      provider.loadObject(ofClass: NSString.self) { value, _ in
        DispatchQueue.main.async {
          if let string = value as? String { item.setResult(string: string) }
          else { item.setNoResult() }
        }
      }
      return
    }
    provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self] data, _ in
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1600
      ]
      guard let data, let source = CGImageSourceCreateWithData(data as CFData, nil),
            let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
            let jpeg = UIImage(cgImage: image).jpegData(compressionQuality: 0.82),
            jpeg.count <= 2 * 1024 * 1024 else {
        DispatchQueue.main.async {
          item.setNoResult()
          self?.onPhotoError([:])
        }
        return
      }
      DispatchQueue.main.async {
        guard let self else { item.setNoResult(); return }
        let photo = PhotoAttachment()
        photo.newJPEG = jpeg.base64EncodedString()
        photo.image = UIImage(cgImage: image)
        let result = self.photoText(photo, leadingBreak: false, trailingBreak: true)
        item.setResult(attributedString: result)
      }
    }
  }

  private func photoText(_ photo: NSTextAttachment, leadingBreak: Bool, trailingBreak: Bool) -> NSAttributedString {
    let attributes: [NSAttributedString.Key: Any] = [
      .foregroundColor: ink, .font: UIFont.preferredFont(forTextStyle: .body)
    ]
    let result = NSMutableAttributedString(string: leadingBreak ? "\n" : "", attributes: attributes)
    let position = result.length
    result.append(NSAttributedString(attachment: photo))
    result.addAttributes(attributes, range: NSRange(location: position, length: 1))
    if trailingBreak { result.append(NSAttributedString(string: "\n", attributes: attributes)) }
    return result
  }

  private func character(at point: CGPoint) -> (index: Int, frame: CGRect)? {
    let inset = editor.textContainerInset
    let manager = editor.layoutManager
    let location = CGPoint(x: point.x - inset.left, y: point.y - inset.top)
    let glyph = manager.glyphIndex(for: location, in: editor.textContainer)
    guard glyph < manager.numberOfGlyphs else { return nil }
    let index = manager.characterIndexForGlyph(at: glyph)
    guard index < editor.textStorage.length else { return nil }
    var frame = manager.boundingRect(forGlyphRange: NSRange(location: glyph, length: 1), in: editor.textContainer)
      .offsetBy(dx: inset.left, dy: inset.top)
    // The blank space beside a photo is for placing the caret.
    if let photo = attachment(at: index) as? PhotoAttachment {
      frame.size = photo.photoSize(width: frame.width)
      frame.origin.y += photoMargin
    }
    return frame.contains(point) ? (index, frame) : nil
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
    let point = touch.location(in: editor)
    guard let (index, frame) = character(at: point) else { return false }
    if gestureRecognizer === linkTap {
      tapped = nil
      tappedPhoto = nil
      if let photo = attachment(at: index) as? PhotoAttachment {
        // On Mac a click on a photo is a drag that never moved. See dragPhoto.
        tappedPhoto = isMac && allowPhotos ? nil : photo.photoId
        return tappedPhoto != nil
      }
      // By touch a note is mostly read, so a tap opens a link until editing
      // starts. With a mouse, the first click places the caret and later ones
      // open links. Asked as the press begins, before it can move focus.
      let editing = editor.isFirstResponder
      let opens = isMac ? editing || gestureRecognizer.modifierFlags.contains(.command) : !editing
      tapped = opens ? link(at: index) : nil
      return tapped != nil
    }
    guard allowPhotos, attachment(at: index) != nil else { return false }
    moving = (index, frame, point)
    return true
  }

  private func link(at index: Int) -> [String: Any]? {
    guard let origin = editor.textStorage.attribute(noteOrigin, at: index, effectiveRange: nil) as? Int,
          links.contains(origin) else { return nil }
    let text = editor.textStorage.string as NSString
    let gaps = CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: "\u{FFFC}"))
    let before = text.rangeOfCharacter(from: gaps, options: .backwards, range: NSRange(location: 0, length: index))
    let after = text.rangeOfCharacter(from: gaps, range: NSRange(location: index, length: text.length - index))
    let start = before.location == NSNotFound ? 0 : NSMaxRange(before)
    let end = after.location == NSNotFound ? text.length : after.location
    return ["origin": origin, "word": text.substring(with: NSRange(location: start, length: end - start))]
  }

  @objc private func openTapped() {
    if let tapped { onOpenLink(tapped) }
    if let tappedPhoto { onOpenPhoto(["id": tappedPhoto]) }
    tapped = nil
    tappedPhoto = nil
  }

  // Pressing a photo also starts the text view's own selection and drag
  // gestures, which would move it without saving the note. They wait for ours.
  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer
  ) -> Bool {
    // The two here never wait for each other: the tap gives up as a lift begins.
    guard other.view === editor, other !== lift, other !== linkTap else { return false }
    // A tap that opens a link shouldn't also start editing. On Mac the click
    // may still move the caret, so selecting text by dragging isn't held up.
    if gestureRecognizer === linkTap { return !isMac }
    return true
  }

  func gestureRecognizer(
    _ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
  ) -> Bool {
    gestureRecognizer === linkTap
  }

  @objc private func dragPhoto(_ gesture: UILongPressGestureRecognizer) {
    guard let moving else { return }
    let point = gesture.location(in: editor)
    let destination = editor.closestPosition(to: point)
    switch gesture.state {
    case .began:
      guard let attachment = attachment(at: moving.index) else { return }
      preview.image = attachment.image
      preview.frame = moving.frame
      insertionLine.backgroundColor = ink
      editor.addSubview(preview)
      editor.addSubview(insertionLine)
    case .changed:
      preview.frame = moving.frame.offsetBy(dx: point.x - moving.origin.x, dy: point.y - moving.origin.y)
      if let destination {
        let caret = editor.caretRect(for: destination)
        insertionLine.frame = CGRect(x: caret.minX, y: caret.minY, width: 3, height: caret.height)
      }
    default:
      preview.removeFromSuperview()
      insertionLine.removeFromSuperview()
      preview.image = nil
      self.moving = nil
      if isMac, gesture.state == .ended, let photo = attachment(at: moving.index) as? PhotoAttachment,
         hypot(point.x - moving.origin.x, point.y - moving.origin.y) < 4 {
        onOpenPhoto(["id": photo.photoId])
        return
      }
      guard gesture.state == .ended, bounds.contains(point), let destination,
            !moving.frame.contains(point) else { return }
      movePhoto(from: moving.index, to: editor.offset(from: editor.beginningOfDocument, to: destination))
    }
  }

  private func attachment(at index: Int) -> NSTextAttachment? {
    guard index < editor.textStorage.length else { return nil }
    return editor.textStorage.attribute(.attachment, at: index, effectiveRange: nil) as? NSTextAttachment
  }

  private func movePhoto(from index: Int, to destination: Int) {
    guard let photo = attachment(at: index) else { return }
    let next = NSMutableAttributedString(attributedString: editor.textStorage)
    let original = next.string as NSString
    let onOwnLine = index == 0 || original.character(at: index - 1) == 10
    let takeBreak = onOwnLine && index + 1 < next.length && original.character(at: index + 1) == 10
    let length = takeBreak ? 2 : 1
    guard destination < index || destination > index + length else { return }
    next.deleteCharacters(in: NSRange(location: index, length: length))
    let offset = destination > index ? destination - length : destination
    let text = next.string as NSString
    let insertion = photoText(photo,
      leadingBreak: offset > 0 && text.character(at: offset - 1) != 10,
      trailingBreak: offset == next.length || text.character(at: offset) != 10)
    next.insert(insertion, at: offset)
    editor.becomeFirstResponder()
    applyMove(next, selection: NSRange(location: offset + insertion.length, length: 0))
  }

  // One undo step restores both the attachment and the line breaks around it.
  private func applyMove(_ text: NSAttributedString, selection: NSRange) {
    let previous = NSAttributedString(attributedString: editor.textStorage)
    let range = editor.selectedRange
    editor.undoManager?.registerUndo(withTarget: self) { view in
      view.applyMove(previous, selection: range)
    }
    editor.undoManager?.setActionName("Move Photo")
    editor.textStorage.setAttributedString(text)
    editor.selectedRange = selection
    textViewDidChange(editor)
  }
}

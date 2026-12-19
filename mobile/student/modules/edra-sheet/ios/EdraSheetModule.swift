import ExpoModulesCore
import UIKit

public class EdraSheetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EdraSheet")
    View(SheetCloseView.self) {
      Events("onCloseRequest")
      Prop("contentHeight") { (view: SheetCloseView, height: Double) in
        view.contentHeight = ceil(height)
      }
      Prop("dark") { (view: SheetCloseView, dark: Bool) in
        view.overrideUserInterfaceStyle = dark ? .dark : .light
      }
      Prop("disabled") { (view: SheetCloseView, disabled: Bool) in
        view.button.isEnabled = !disabled
      }
      Prop("label") { (view: SheetCloseView, label: String) in
        view.button.accessibilityLabel = label
      }
    }
  }
}

final class SheetCloseView: ExpoView {
  let onCloseRequest = EventDispatcher()
  let button = UIButton(type: .system)
  private weak var sheet: UISheetPresentationController?
  var contentHeight: CGFloat = 0 {
    didSet {
      guard contentHeight != oldValue, let sheet else { return }
      sheet.invalidateDetents()
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    var config: UIButton.Configuration
    if #available(iOS 26.0, *) {
      config = .glass()
    } else {
      config = .gray()
    }
    config.cornerStyle = .capsule
    config.contentInsets = .zero
    config.baseForegroundColor = .label
    // Hugeicons cancel-01, from assets/hugeicons/cancel-01.svg at its 24pt design size.
    config.image = UIGraphicsImageRenderer(size: CGSize(width: 24, height: 24)).image { _ in
      let path = UIBezierPath()
      path.lineWidth = 1.5
      path.lineCapStyle = .round
      path.move(to: CGPoint(x: 18, y: 6))
      path.addLine(to: CGPoint(x: 6, y: 18))
      path.move(to: CGPoint(x: 6, y: 6))
      path.addLine(to: CGPoint(x: 18, y: 18))
      path.stroke()
    }.withRenderingMode(.alwaysTemplate)
    button.configuration = config
    button.addAction(UIAction { [weak self] _ in self?.onCloseRequest() }, for: .touchUpInside)
    addSubview(button)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    button.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    guard window != nil else { return }
    // Leave the RN modal's interactive dismissal delegate and presentation lifecycle intact.
    var responder: UIResponder? = self
    while let current = responder {
      defer { responder = current.next }
      guard let controller = current as? UIViewController,
        controller.modalPresentationStyle == .pageSheet,
        let presentation = controller.sheetPresentationController
      else { continue }
      sheet = presentation
      presentation.prefersGrabberVisible = true
      presentation.prefersScrollingExpandsWhenScrolledToEdge = false
      let fit = UISheetPresentationController.Detent.custom(identifier: .init("content")) {
        [weak self] context in
        min(context.maximumDetentValue, max(160, self?.contentHeight ?? 0))
      }
      presentation.detents = [fit, .large()]
      presentation.selectedDetentIdentifier = fit.identifier
      break
    }
  }
}

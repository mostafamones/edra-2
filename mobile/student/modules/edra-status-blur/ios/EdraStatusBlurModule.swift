import ExpoModulesCore
import UIKit

public class EdraStatusBlurModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EdraStatusBlur")
    View(StatusBlurView.self) {
      Prop("dark") { (view: StatusBlurView, dark: Bool) in
        view.setAppearance(dark: dark)
      }
    }
  }
}

// UIKit copies the visual effect's mask. A mask on its parent can be ignored by the backdrop.
private final class FeatherMask: UIView {
  override class var layerClass: AnyClass { CAGradientLayer.self }

  override init(frame: CGRect) {
    super.init(frame: frame)
    let gradient = layer as! CAGradientLayer
    gradient.colors = [1.0, 0.96, 0.84, 0.42, 0.08, 0.0].map {
      UIColor.black.withAlphaComponent($0).cgColor
    }
    gradient.locations = [0, 0.24, 0.48, 0.68, 0.88, 1]
  }

  required init?(coder: NSCoder) { nil }
}

final class StatusBlurView: ExpoView {
  private let shade = UIImageView()
  private var edge: UIInteraction?
  private var legacyBlur: UIVisualEffectView?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    if #available(iOS 26.0, *) {
      let interaction = UIScrollEdgeElementContainerInteraction()
      interaction.edge = .top
      addInteraction(interaction)
      edge = interaction
    } else {
      let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterial))
      addSubview(blur)
      legacyBlur = blur
    }
    addSubview(shade)
  }

  // The screen color blends into the unscrolled canvas. UIKit softens the moving content
  // underneath this image, with no material panel covering the status bar.
  func setAppearance(dark: Bool) {
    overrideUserInterfaceStyle = dark ? .dark : .light
    let color: UIColor = dark ? .black : .white
    let size = CGSize(width: 1, height: 100)
    shade.image = UIGraphicsImageRenderer(size: size).image { context in
      let colors = [0.58, 0.36, 0.10, 0.0].map { color.withAlphaComponent($0).cgColor }
      guard let gradient = CGGradient(
        colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray,
        locations: [0, 0.45, 0.75, 1]
      ) else { return }
      context.cgContext.drawLinearGradient(
        gradient, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
    }
  }

  // The Home scroll view is a sibling wrapped in React Native's scroll component.
  private func scrollView(in view: UIView) -> UIScrollView? {
    if let scroll = view as? UIScrollView { return scroll }
    for child in view.subviews where child !== self {
      if let scroll = scrollView(in: child) { return scroll }
    }
    return nil
  }

  private func connectEdge() {
    guard #available(iOS 26.0, *),
      let interaction = edge as? UIScrollEdgeElementContainerInteraction,
      let parent = superview, let scroll = scrollView(in: parent)
    else { return }
    if interaction.scrollView !== scroll {
      scroll.topEdgeEffect.style = .soft
      scroll.topEdgeEffect.isHidden = false
      interaction.scrollView = scroll
    }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil { connectEdge() }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    shade.frame = bounds
    connectEdge()
    if let blur = legacyBlur, blur.frame != bounds {
      blur.frame = bounds
      blur.mask = FeatherMask(frame: blur.bounds)
    }
  }
}

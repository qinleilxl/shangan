import SwiftUI

extension View {
  @ViewBuilder
  func studyPopover<Panel: View>(
    isPresented: Binding<Bool>, panel: Color? = nil, @ViewBuilder content: @escaping () -> Panel
  ) -> some View {
    #if os(iOS)
      if #available(iOS 16.4, *) {
        if let panel {
          popover(isPresented: isPresented, arrowEdge: .top) {
            content().presentationCompactAdaptation(.popover).presentationBackground(panel)
          }
        } else {
          popover(isPresented: isPresented) { content().presentationCompactAdaptation(.popover) }
        }
      } else {
        // SwiftUI turns a popover into a sheet in narrow Split View before 16.4.
        background {
          AnchoredPanel(presented: isPresented, color: panel, content: content)
            .allowsHitTesting(false)
        }
      }
    #else
      popover(isPresented: isPresented, arrowEdge: panel == nil ? nil : .top) {
        content().presentationCompactAdaptation(.popover)
      }
    #endif
  }
}

#if os(iOS)
  // Keep a view, not a child controller, in the toolbar. A child controller
  // can prevent NavigationSplitView from replacing its detail on selection.
  private struct AnchoredPanel<Panel: View>: UIViewRepresentable {
    @Binding var presented: Bool
    @Environment(\.colorScheme) private var scheme
    let color: Color?
    let content: () -> Panel
    private var interfaceStyle: UIUserInterfaceStyle { scheme == .dark ? .dark : .light }

    func makeUIView(context: Context) -> Anchor { Anchor() }
    func updateUIView(_ anchor: Anchor, context: Context) {
      anchor.panel = self
      anchor.update()
    }
    static func dismantleUIView(_ anchor: Anchor, coordinator: ()) {
      anchor.panel = nil
      anchor.host?.dismiss(animated: false)
    }

    // UIKit's presentation delegate only receives interactive dismissals. The
    // close button inside BrushOptions can also dismiss the hosting controller.
    final class Host: UIHostingController<Panel> {
      var onDismiss: (() -> Void)?
      override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if isBeingDismissed || presentingViewController == nil { onDismiss?() }
      }
    }

    final class Anchor: UIView, UIPopoverPresentationControllerDelegate {
      var panel: AnchoredPanel?
      weak var host: Host?

      override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil { update() }
      }

      func update() {
        guard let panel, panel.presented else {
          host?.dismiss(animated: true)
          host = nil
          return
        }
        if let host {
          host.overrideUserInterfaceStyle = panel.interfaceStyle
          host.rootView = panel.content()
          return
        }
        guard window != nil else { return }
        var responder = next
        while let current = responder, !(current is UIViewController) { responder = current.next }
        guard let presenter = responder as? UIViewController else { return }
        let controller = Host(rootView: panel.content())
        controller.onDismiss = { [weak self, weak controller] in
          guard let self, let controller, self.host === controller else { return }
          self.host = nil
          self.panel?.presented = false
        }
        controller.modalPresentationStyle = .popover
        controller.sizingOptions = .preferredContentSize
        controller.overrideUserInterfaceStyle = panel.interfaceStyle
        guard let popover = controller.popoverPresentationController else { return }
        popover.sourceView = self
        popover.delegate = self
        if let color = panel.color {
          popover.backgroundColor = UIColor(color)
          popover.permittedArrowDirections = .up
        }
        host = controller
        presenter.present(controller, animated: true)
      }

      func adaptivePresentationStyle(for controller: UIPresentationController) -> UIModalPresentationStyle {
        .none
      }
      func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        (presentationController.presentedViewController as? Host)?.onDismiss?()
      }
    }
  }
#endif

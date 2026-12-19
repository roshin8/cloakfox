// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
import SwiftUI

enum GuidePlacement {
    case below, above, left, right

    var angle: Double {
        switch self {
        case .below: return 0
        case .above: return 180
        case .left: return 90
        case .right: return -90
        }
    }

    // AppKit uses a bottom-left origin. Prefer the space directly below
    // the app list, then the opposite edge, then an available side.
    static func layout(window: CGRect, screen: CGRect, height: (CGFloat) -> CGFloat)
        -> (placement: Self, frame: CGRect) {
        let gap: CGFloat = 8
        let safe = screen.insetBy(dx: gap, dy: gap)
        let width = min(531, window.width - 20, safe.width)
        let h = height(width)
        let x = max(safe.minX, min(window.maxX - 10 - width, safe.maxX - width))
        let bottom = window.minY - gap - h
        if bottom >= safe.minY {
            return (.below, CGRect(x: x, y: bottom, width: width, height: h))
        }
        if window.maxY + gap + h <= safe.maxY {
            return (.above, CGRect(x: x, y: window.maxY + gap, width: width, height: h))
        }
        let left = window.minX - safe.minX - gap
        let right = safe.maxX - window.maxX - gap
        let sideWidth = min(width, max(left, right))
        if sideWidth >= 360 {
            let sideHeight = height(sideWidth)
            let sideX = right >= left ? window.maxX + gap : window.minX - gap - sideWidth
            let y = max(safe.minY, min(window.minY, safe.maxY - sideHeight))
            return (right >= left ? .right : .left,
                    CGRect(x: sideX, y: y, width: sideWidth, height: sideHeight))
        }
        // A maximized Settings window can occupy the entire usable display.
        return (.below, CGRect(x: x, y: safe.minY, width: width, height: h))
    }
}

// Presentation only. PermissionFlow owns the window, tracking, native file
// drag, and pass-through to the drop destination.
struct PermissionFlowPanelView: View {
    @ObservedObject var controller: PermissionFlowController

    var body: some View {
        HStack(alignment: .top, spacing: 17) {
            Button {
                controller.closePanel()
                // The browser that opened this visit always owns the panel.
                NSRunningApplication.current.activate(options: [.activateIgnoringOtherApps])
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 12, weight: .semibold))
                    .frame(width: 28, height: 28)
                    .background(.primary.opacity(0.06), in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Back")
            .help("Return to the browser")
            .padding(.top, 56)

            if let url = controller.preferredAppURL {
                let name = url.deletingPathExtension().lastPathComponent
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 7) {
                        HintArrow(dragging: controller.isDraggingApp)
                            .rotationEffect(.degrees(controller.placement.angle))
                        // Treat a custom desktop name as literal text, never Markdown.
                        let subject = name.count > 24 ? "this app" : name
                        Text("Drag \(Text(verbatim: subject).foregroundColor(.primary)) into the Screen Recording list")
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                            .minimumScaleFactor(0.9)
                            .padding(.top, 8)
                    }
                    .padding(.leading, 5)
                    .frame(height: 48)

                    AppDragItemView(url: url, localeIdentifier: controller.localeIdentifier) {
                        controller.setPanelDragging($0, url: url)
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 42)
                    .help(controller.dragNotice ?? "Drag \(name) into System Settings")
                    .accessibilityLabel(Text(verbatim: name))

                    if let notice = controller.dragNotice {
                        Text(verbatim: notice)
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(minHeight: 20)
                    }
                }
                .frame(minHeight: 110, alignment: .top)
            }
        }
        .padding(.leading, 18)
        .padding(.trailing, 10)
        .frame(maxWidth: .infinity)
        .fixedSize(horizontal: false, vertical: true)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 17, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 17, style: .continuous)
                .strokeBorder(.primary.opacity(0.12))
                .allowsHitTesting(false)
        }
    }
}

private struct HintArrow: View {
    let dragging: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    // The macOS 27 command line SDK lacks the new @State macro plugin.
    private typealias Phase = State<Bool>
    @Phase private var lifted = false

    // One contour keeps the border equally thick under the head and along
    // the stem. Coordinates are in the 28 × 32 point frame below.
    private static let arrow = Path { path in
        path.move(to: CGPoint(x: 12.5, y: 2))
        path.addQuadCurve(to: CGPoint(x: 15.5, y: 2), control: CGPoint(x: 14, y: 0.5))
        path.addLine(to: CGPoint(x: 25.75, y: 13))
        path.addCurve(to: CGPoint(x: 24.25, y: 16.5),
                      control1: CGPoint(x: 27, y: 14.35), control2: CGPoint(x: 26, y: 16.5))
        path.addLine(to: CGPoint(x: 19.5, y: 16.5))
        path.addArc(tangent1End: CGPoint(x: 19.5, y: 30.5),
                    tangent2End: CGPoint(x: 8.5, y: 30.5), radius: 2.5)
        path.addArc(tangent1End: CGPoint(x: 8.5, y: 30.5),
                    tangent2End: CGPoint(x: 8.5, y: 16.5), radius: 2.5)
        path.addLine(to: CGPoint(x: 8.5, y: 16.5))
        path.addLine(to: CGPoint(x: 3.75, y: 16.5))
        path.addCurve(to: CGPoint(x: 2.25, y: 13),
                      control1: CGPoint(x: 2, y: 16.5), control2: CGPoint(x: 1, y: 14.35))
        path.closeSubpath()
    }

    var body: some View {
        Self.arrow
            .fill(Color(red: 0, green: 0.49, blue: 1))
            .overlay { Self.arrow.stroke(.white, style: StrokeStyle(lineWidth: 2, lineJoin: .round)) }
            .compositingGroup()
            .frame(width: 28, height: 32)
            .shadow(color: .black.opacity(0.25), radius: 2, y: 1)
            .offset(y: lifted && !reduceMotion && !dragging ? -6 : 0)
            .animation(reduceMotion || dragging ? nil : .easeInOut(duration: 0.65).repeatForever(), value: lifted)
            .onAppear { lifted = true }
            .onChange(of: dragging) { lifted = !$0 }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

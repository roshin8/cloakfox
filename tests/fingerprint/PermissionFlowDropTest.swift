// Manual macOS integration probe. No TCC writes, no real System Settings drop.
// Run scripts/permission-flow/build.sh <output> arm64 test, launch the resulting
// DropTest app, then drag the app row up into its local receiving area.
import AppKit
import SwiftUI

@MainActor
private final class Receiver: NSView {
    let label = NSTextField(labelWithString: "Drop the app here to verify its file URL")
    let controller = PermissionFlowController()
    let expected = Bundle.main.bundleURL.standardizedFileURL
    var starts = 0

    init() {
        super.init(frame: NSRect(x: 0, y: 0, width: 510, height: 290))
        registerForDraggedTypes([.fileURL])
        label.frame = NSRect(x: 8, y: 195, width: 494, height: 30)
        label.alignment = .center
        addSubview(label)
        controller.registerDroppedApp(expected)
        controller.dragNotice = "Local test only. No permission changes."
        controller.onDragStart = { [weak self] _ in
            guard let self else { return }
            starts += 1
            label.stringValue = validItem(NSPasteboard(name: .drag))
                ? "Native drag \(starts) has the expected app URL. Drop here."
                : "Drag \(starts) started. Drop above the panel."
        }
        let guide = NSHostingView(rootView: PermissionFlowPanelView(controller: controller))
        guide.frame = NSRect(x: 0, y: 0, width: 510, height: 120)
        addSubview(guide)
    }

    required init?(coder: NSCoder) { fatalError() }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation { .copy }
    func validItem(_ pb: NSPasteboard) -> Bool {
        let files = pb.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]
        return files?.count == 1 && files?.first?.standardizedFileURL.path == expected.path
            && pb.string(forType: .fileURL).flatMap { URL(string: $0) }?.path == expected.path
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        let ok = validItem(sender.draggingPasteboard) && controller.isDraggingApp && starts > 0
        label.stringValue = ok ? "PASS — native file URL and path received (drag \(starts))" : "FAIL — invalid drag"
        return ok
    }
}

@main
struct DropTest {
    static func checkPlacement() {
        let screen = CGRect(x: -1563, y: 1117, width: 1728, height: 1084)
        let window = CGRect(x: -1152, y: 1286, width: 740, height: 625)
        func layout(_ frame: CGRect) -> (placement: GuidePlacement, frame: CGRect) {
            GuidePlacement.layout(window: frame, screen: screen) { $0 < 500 ? 130 : 110 }
        }
        let normal = layout(window)
        precondition(normal.placement == .below && normal.frame.maxY == window.minY - 8)
        precondition(normal.frame.maxX == window.maxX - 10 && screen.contains(normal.frame))
        let low = window.offsetBy(dx: 0, dy: -160)
        precondition(layout(low).placement == .above && layout(low).frame.minY == low.maxY + 8)
        let tall = CGRect(x: screen.midX - 370, y: screen.minY, width: 740, height: screen.height)
        for offset: CGFloat in [-50, 50] {
            let shifted = tall.offsetBy(dx: offset, dy: 0)
            let side = layout(shifted)
            precondition(side.placement == (offset > 0 ? .left : .right))
            precondition(!side.frame.intersects(shifted) && screen.contains(side.frame))
        }
        precondition(screen.contains(layout(screen).frame))
    }

    @MainActor static func main() {
        checkPlacement()
        precondition(RecordingPane.classify("Screen & System Audio Recording") == .recording)
        precondition(RecordingPane.classify("Screen Recording") == .recording)
        precondition(RecordingPane.classify("Privacy & Security") == .other)
        precondition(RecordingPane.classify("Menu Bar") == .other)
        precondition(RecordingPane.classify(nil) == .unknown)
        precondition(RecordingPane.classify("").showsGuide)
        precondition(RecordingPane.classify(nil).showsGuide)
        precondition(RecordingPane.classify("System Settings").showsGuide)
        precondition(RecordingPane.classify("Screen Recording").showsGuide)
        precondition(!RecordingPane.classify("Wi-Fi").showsGuide)
        let page: (id: CGWindowID, pane: RecordingPane) = (7, .recording)
        var visit = RecordingVisit(now: 0)
        precondition(visit.update(frontmost: false, window: nil, now: 0) == .wait)
        precondition(visit.update(frontmost: true, window: (7, .other), now: 1) == .wait)
        precondition(visit.update(frontmost: true, window: page, now: 2) == .present)
        precondition(visit.update(frontmost: true, window: page, now: 500) == .present)
        for window: (CGWindowID, RecordingPane)? in [nil, (7, .other), (8, .recording)] {
            var copy = visit
            precondition(copy.update(frontmost: true, window: window, now: 501) == .end)
        }
        precondition(visit.update(frontmost: false, window: nil, now: 501) == .end)
        var failed = RecordingVisit(now: 0)
        precondition(failed.update(frontmost: true, window: page, now: 20) == .end)
        var hiddenTitle = RecordingVisit(now: 0)
        precondition(hiddenTitle.update(frontmost: true, window: (7, .unknown), now: 1) == .present)
        precondition(hiddenTitle.update(frontmost: true, window: nil, now: 2) == .end)
        let regularID = "org.mozilla.cloakfox"
        let appearanceID = "org.mozilla.cloakfox.appearance.firefox"
        let custom = URL(fileURLWithPath: "/private/test/Work Browser.app", isDirectory: true)
        precondition(ScreenRecordingTarget(identifier: "org.mozilla.firefox", executable: "firefox", url: custom) == nil)
        precondition(ScreenRecordingTarget(identifier: regularID, executable: "firefox", url: custom) == nil)
        if CommandLine.arguments.contains("--check-pair") {
            let regular = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
            let appearance = URL(fileURLWithPath: CommandLine.arguments[3], isDirectory: true)
            let cases = [
                (ScreenRecordingTarget(bundle: Bundle(url: regular)!)!, regular, regularID),
                (ScreenRecordingTarget(bundle: Bundle(url: appearance)!)!, appearance, appearanceID),
                (ScreenRecordingTarget(identifier: appearanceID, executable: "firefox", url: custom)!, custom, appearanceID),
            ]
            for (target, own, expectedID) in cases {
                let flow = PermissionFlowController()
                var resets: [[String]] = []
                var failNext = false
                ScreenRecording.configureDrag(flow, target: target) { target in
                    resets.append(target.resetArguments)
                    if failNext { throw CocoaError(.executableLoad) }
                }
                precondition(flow.droppedApps == [own])
                precondition(flow.preferredAppURL == own)
                for (_, other, _) in cases where other != own {
                    flow.onDragStart?(other)
                }
                let warning = flow.dragNotice
                precondition(warning?.contains("cancel") == true)
                flow.onDragStart?(URL(fileURLWithPath: "/Applications/Firefox.app"))
                precondition(resets.isEmpty)
                let host = NSHostingView(rootView: PermissionFlowPanelView(controller: flow))
                host.frame = NSRect(x: 0, y: 0, width: 531, height: 110)
                let receiver = NSView(frame: host.frame)
                receiver.addSubview(host)
                let window = NSWindow(contentRect: receiver.frame, styleMask: .borderless, backing: .buffered, defer: false)
                window.contentView = receiver
                window.contentView?.layoutSubtreeIfNeeded()
                func sources(_ root: NSView) -> [AppDragSourceView] {
                    if let source = root as? AppDragSourceView { return [source] }
                    return root.subviews.flatMap { sources($0) }
                }
                let items = sources(host)
                precondition(items.count == 1)
                let item = items[0]
                precondition(item.bounds.width > 400)
                // Simulate cancellation, a reset failure and a retry from the same row.
                for step in 0..<3 {
                    let center = receiver.convert(NSPoint(x: item.bounds.midX, y: item.bounds.midY), from: item)
                    precondition(receiver.hitTest(center) === item)
                    failNext = step == 1
                    item.onDragStateChange?(true)
                    item.onDragStateChange?(true)
                    precondition(resets.count == step + 1)
                    precondition(resets.last == ["reset", "ScreenCapture", expectedID])
                    precondition(failNext ? flow.dragNotice?.contains("failed") == true : flow.dragNotice == warning)
                    item.onDragStateChange?(false)
                    precondition(resets.count == step + 1)
                }
            }
            return
        }
        if CommandLine.arguments.contains("--check-placement") { return }
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        let view = Receiver()
        let window = NSWindow(contentRect: view.frame, styleMask: [.titled, .closable], backing: .buffered, defer: false)
        window.title = "Cloakfox local drag test"
        window.contentView = view
        window.center()
        window.makeKeyAndOrderFront(nil)
        app.activate(ignoringOtherApps: true)
        view.layoutSubtreeIfNeeded()
        // Confirm hit testing reaches the native source from both the icon
        // and the empty portion of the row.
        @MainActor func checkRow() {
            guard let source = findSource(view) else { fatalError("Missing drag source") }
            for x in [0.04, 0.45, 0.9] {
                let point = view.convert(NSPoint(x: source.bounds.width * x, y: source.bounds.midY), from: source)
                precondition(view.hitTest(point) === source, "Drag hit missed the row at \(point)")
            }
        }
        @MainActor func findSource(_ root: NSView) -> AppDragSourceView? {
            if let source = root as? AppDragSourceView { return source }
            for subview in root.subviews {
                if let source = findSource(subview) { return source }
            }
            return nil
        }
        checkRow()
        let test = NSPasteboard.withUniqueName()
        precondition(test.writeObjects([view.expected as NSURL]) && view.validItem(test))
        test.releaseGlobally()
        app.run()
    }
}

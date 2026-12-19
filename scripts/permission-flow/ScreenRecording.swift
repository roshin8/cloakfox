// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.
import AppKit
import SystemSettingsKit

// Only these running browser identities may be reset. The row label and
// the dropped file's name must never determine a permission identifier.
struct ScreenRecordingTarget {
    let identifier: String
    let url: URL
    let warning: String

    init?(bundle: Bundle) {
        self.init(identifier: bundle.bundleIdentifier, executable: bundle.executableURL?.lastPathComponent,
                  url: bundle.bundleURL)
    }

    init?(identifier: String?, executable: String?, url: URL) {
        guard let identifier else { return nil }
        switch (identifier, executable) {
        case ("org.mozilla.cloakfox", "cloakfox"):
            warning = "Dragging resets access for all Cloakfox profiles, even if you cancel."
        case ("org.mozilla.cloakfox.appearance.firefox", "firefox"):
            warning = "Dragging resets access for all Firefox Appearance profiles, even if you cancel."
        default: return nil
        }
        self.identifier = identifier
        self.url = url.standardizedFileURL
    }

    var resetArguments: [String] { ["reset", "ScreenCapture", identifier] }

    func resetScreenRecording() throws {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/tccutil")
        process.arguments = resetArguments
        try process.run()
        // Finish before the user can drop the app. A late reset could undo
        // the new approval.
        process.waitUntilExit()
        if process.terminationStatus != 0 { throw CocoaError(.executableLoad) }
    }
}

// A visible Settings window can have a redacted title until permission is
// granted. Only accept such a window during an explicit visit from Cloakfox.
enum RecordingPane {
    case recording, other, unknown

    var showsGuide: Bool { self == .recording || self == .unknown }

    static let titles: Set<String> = {
        var result: Set<String> = ["Screen Recording", "Screen & System Audio Recording",
                                   "Screen and System Audio Recording"]
        let path = "/System/Library/ExtensionKit/Extensions/SecurityPrivacyExtension.appex"
        if let title = Bundle(path: path)?.localizedString(forKey: "SCREEN_CAPTURE_HEADER",
                                                           value: "", table: "Localizable"),
           !title.isEmpty, title != "SCREEN_CAPTURE_HEADER" {
            result.insert(title)
        }
        return result
    }()

    static func classify(_ title: String?) -> Self {
        guard let title, !title.isEmpty, title != "System Settings" else { return .unknown }
        return titles.contains(title) ? .recording : .other
    }

    static func current(pid: pid_t) -> (id: CGWindowID, pane: Self)? {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements],
                                                  kCGNullWindowID) as? [[String: Any]]
        guard let main = windows?.first(where: { entry in
            guard entry[kCGWindowOwnerPID as String] as? pid_t == pid,
                  entry[kCGWindowLayer as String] as? Int == 0,
                  let bounds = entry[kCGWindowBounds as String] as? NSDictionary,
                  let rect = CGRect(dictionaryRepresentation: bounds) else { return false }
            return rect.width > 320 && rect.height > 240
        }), let id = main[kCGWindowNumber as String] as? CGWindowID else { return nil }
        return (id, classifyWindow(main, pid: pid))
    }

    private static func classifyWindow(_ main: [String: Any], pid: pid_t) -> Self {
        if let name = main[kCGWindowName as String] as? String, !name.isEmpty {
            return classify(name)
        }
        guard AXIsProcessTrusted() else { return .unknown }
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.08)
        var window: CFTypeRef?, title: CFTypeRef?
        guard AXUIElementCopyAttributeValue(app, kAXMainWindowAttribute as CFString, &window) == .success,
              let window, CFGetTypeID(window) == AXUIElementGetTypeID() else { return .unknown }
        let element = window as! AXUIElement
        AXUIElementSetMessagingTimeout(element, 0.08)
        AXUIElementCopyAttributeValue(element, kAXTitleAttribute as CFString, &title)
        return classify(title as? String)
    }
}

// A click authorizes one Settings window. Allow time for the deep link to
// launch Settings or change panes. Once visible, the panel has no timer limit.
struct RecordingVisit {
    enum Action { case wait, present, end }
    private let deadline: TimeInterval
    private var windowID: CGWindowID?
    private var reachedSettings = false

    init(now: TimeInterval) { deadline = now + 10 }

    mutating func update(frontmost: Bool, window: (id: CGWindowID, pane: RecordingPane)?,
                         now: TimeInterval) -> Action {
        if let windowID {
            guard frontmost, let window, window.id == windowID, window.pane.showsGuide
            else { return .end }
            return .present
        }
        guard now < deadline, frontmost || !reachedSettings else { return .end }
        guard frontmost else { return .wait }
        reachedSettings = true
        guard let window, window.pane.showsGuide else { return .wait }
        windowID = window.id
        return .present
    }
}

@MainActor
final class ScreenRecording {
    static let shared = ScreenRecording()
    private let settingsID = "com.apple.systempreferences"
    // Only the browser that opened Settings supplies the drag item and reset ID.
    private let target = ScreenRecordingTarget(bundle: .main)
    private var observer: NSObjectProtocol?
    private var timer: Timer?
    private var guide: PermissionFlowController?
    private var visit: RecordingVisit?

    private func leave() {
        visit = nil
        timer?.invalidate()
        timer = nil
        if let observer {
            NSWorkspace.shared.notificationCenter.removeObserver(observer)
            self.observer = nil
        }
        guide?.closePanel()
        guide = nil
    }

    func show() -> Bool {
        guard target != nil else { return false }
        leave()
        guard SystemSettings.open(url: PermissionFlowPane.screenRecording.settingsURL) else { return false }
        visit = RecordingVisit(now: ProcessInfo.processInfo.systemUptime)
        observer = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.refresh() }
        }
        // Pane changes and window closure can happen without app activation.
        timer = Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.refresh() }
        }
        refresh()
        return true
    }

    private func refresh() {
        guard visit != nil, let target, guide?.isDraggingApp != true else { return }
        if let guide, !guide.isOpen { leave(); return }
        let settings = NSWorkspace.shared.frontmostApplication
        let frontmost = settings?.bundleIdentifier == settingsID
        let window = frontmost ? settings.flatMap { RecordingPane.current(pid: $0.processIdentifier) } : nil
        switch visit?.update(frontmost: frontmost, window: window, now: ProcessInfo.processInfo.systemUptime) {
        case .wait, nil: return
        case .end: leave(); return
        case .present: break
        }
        if let guide {
            guide.updateFrontmostAppState()
            return
        }
        let flow = PermissionFlowController()
        guide = flow
        Self.configureDrag(flow, target: target) { try $0.resetScreenRecording() }
        flow.authorize(pane: .screenRecording, openSettings: false)
    }

    static func configureDrag(_ flow: PermissionFlowController, target: ScreenRecordingTarget,
                              reset: @escaping (ScreenRecordingTarget) throws -> Void) {
        flow.registerDroppedApp(target.url)
        flow.dragNotice = target.warning
        flow.onDragStart = { [weak flow] url in
            guard let flow, url == target.url else { return }
            do {
                try reset(target)
                flow.dragNotice = target.warning
            } catch {
                flow.dragNotice = "Reset failed. Remove the old entry manually before dragging again."
            }
        }
    }
}

@MainActor
@_cdecl("CloakfoxShowScreenRecordingGuide")
public func showScreenRecordingGuide() -> Int32 {
    ScreenRecording.shared.show() ? 1 : 0
}

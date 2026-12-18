import AppKit
import WebKit

// A disposable, local two-tab host for macOS WebKit. No Web Inspector
// connection and no emulation of a page's visibility or focus state.
guard ProcessInfo.processInfo.environment["RUNNER_ENVIRONMENT"] == "github-hosted",
      ProcessInfo.processInfo.environment["GITHUB_ACTIONS"] == "true",
      CommandLine.arguments.count == 2, let address = URL(string: CommandLine.arguments[1]),
      address.scheme == "http", address.host == "127.0.0.1" else { exit(2) }

final class Reader: NSObject, NSApplicationDelegate, WKScriptMessageHandler {
    private let address: URL
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1120, height: 700),
                          styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
    let tabs = NSTabView()
    var story: WKWebView!
    let notes = NSTextView()

    init(address: URL) {
        self.address = address
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(self, name: "tabs")
        story = WKWebView(frame: .zero, configuration: config)
        notes.string = "Reading notes"
        window.contentView = tabs
        for (label, view) in [("Story", story as NSView), ("Notes", notes as NSView)] {
            let item = NSTabViewItem(identifier: label)
            item.label = label
            item.view = view
            tabs.addTabViewItem(item)
        }
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        selectStory()
        story.load(URLRequest(url: address))
    }

    func selectStory() {
        tabs.selectTabViewItem(at: 0)
        window.makeFirstResponder(story)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === story, message.frameInfo.isMainFrame,
              message.frameInfo.securityOrigin.host == "127.0.0.1",
              message.frameInfo.securityOrigin.port == address.port,
              let data = message.body as? [String: Any], let action = data["action"] as? String else { exit(3) }
        switch action {
        case "ready", "story":
            selectStory()
        case "notes":
            tabs.selectTabViewItem(at: 1)
            window.makeFirstResponder(notes)
        case "click":
            guard let x = data["x"] as? Double, let y = data["y"] as? Double,
                  tabs.selectedTabViewItem?.view === story else { exit(4) }
            let point = NSPoint(x: x, y: story.isFlipped ? y : story.bounds.height - y)
            guard story.bounds.contains(point) else { exit(5) }
            let location = story.convert(point, to: nil)
            for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
                guard let event = NSEvent.mouseEvent(with: type, location: location, modifierFlags: [],
                           timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                           context: nil, eventNumber: 0, clickCount: 1, pressure: 1) else { exit(6) }
                window.sendEvent(event)
            }
        default:
            exit(7)
        }
    }
}

let app = NSApplication.shared
let reader = Reader(address: address)
app.setActivationPolicy(.regular)
app.delegate = reader
app.run()

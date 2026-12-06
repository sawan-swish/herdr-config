// Herdr Notch: a Dynamic Island in the Mac's notch showing what Herdr's agents are doing.
// Reads herdr-core (`hc ls --json`, `hc read`) once a second. Invisible when nothing runs, grows wings while an
// agent works, drops down into a list on hover; click an agent to jump to it in Herdr.
import AppKit
import SwiftUI
import os

let home = FileManager.default.homeDirectoryForCurrentUser.path
let hcPath = "\(home)/.local/bin/hc"
let herdrAppPath = "\(home)/.local/bin/herdr-app"

// MARK: - Reading the agents

struct Agent: Identifiable, Equatable {
  let id: String          // terminal address, e.g. "t1"
  let app: String         // "claude-code", "codex", ...
  var status: String      // working, blocked, idle, done
  let place: String       // "space / tab"
  var verb: String? = nil
  var detail: String? = nil
  var action: String? = nil

  var name: String {
    switch app {
    case "claude-code", "claude": "Claude"
    case "codex": "Codex"
    case "opencode": "OpenCode"
    default: app.prefix(1).uppercased() + app.dropFirst()
    }
  }
}

struct Listing: Decodable {
  struct Terminal: Decodable { let address: String; let agent: String?; let status: String?; let state: String?; let `where`: String? }
  let terminals: [Terminal]
}

// Claude Code's "✻ Whirring… (17s · ↓ 1.3k tokens · esc to interrupt)" line, and the "⏺ …" line above it.
func parseScreen(_ text: String) -> (verb: String, detail: String?, action: String?)? {
  let lines = text.components(separatedBy: "\n")
  for i in lines.indices.reversed() {
    guard let m = lines[i].firstMatch(of: /^\s*[^\w\s]\s+([A-Z][\w-]*…)\s*(?:\(([^)]*)\))?/) else { continue }
    var action: String?
    for j in stride(from: i - 1, through: 0, by: -1) {
      if let a = lines[j].firstMatch(of: /^\s*⏺\s+(.+?)\s*$/) { action = String(a.1); break }
    }
    let detail = m.2.map { $0.split(separator: "·").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty && !$0.contains("interrupt") }.joined(separator: " · ") }
    return (String(m.1), detail?.isEmpty == false ? detail : nil, action)
  }
  return nil
}

@concurrent
func run(_ path: String, _ args: [String]) async -> String? {
  let p = Process(), out = Pipe()
  p.executableURL = URL(fileURLWithPath: path)
  p.arguments = args
  p.standardOutput = out
  p.standardError = FileHandle.nullDevice
  do { try p.run() } catch { return nil }
  let data = out.fileHandleForReading.readDataToEndOfFile()
  p.waitUntilExit()
  return p.terminationStatus == 0 ? String(decoding: data, as: UTF8.self) : nil
}

@MainActor @Observable final class Island {
  var agents: [Agent] = []
  var finished: Agent?
  var hovering = false
  var tucked = false
  private var finishedAt: Date?

  var active: [Agent] { agents.filter { $0.status == "working" || $0.status == "blocked" } }
  var blocked: Agent? { agents.first { $0.status == "blocked" } }
  var lead: Agent? { blocked ?? agents.first { $0.status == "working" } ?? finished }

  func start() {
    Task { while true { await refresh(); try? await Task.sleep(for: .seconds(1)) } }
  }

  func refresh() async {
    guard let json = await run(hcPath, ["ls", "--json"]),
          let list = try? JSONDecoder().decode(Listing.self, from: Data(json.utf8)) else { return }
    var next = list.terminals.compactMap { t -> Agent? in
      guard let status = t.status, t.state == "live" else { return nil }
      return Agent(id: t.address, app: t.agent ?? "agent", status: status, place: t.where ?? "")
    }
    for i in next.indices where next[i].status == "working" {
      if let screen = await run(hcPath, ["read", next[i].id]), let s = parseScreen(screen) {
        next[i].verb = s.verb; next[i].detail = s.detail; next[i].action = s.action
      }
    }
    for old in agents where old.status == "working" {
      if let now = next.first(where: { $0.id == old.id }), now.status != "working", now.status != "blocked" {
        finished = Agent(id: old.id, app: old.app, status: "done", place: old.place, action: old.action)
        finishedAt = .now
      }
    }
    if let at = finishedAt, Date.now.timeIntervalSince(at) > 6 { finished = nil; finishedAt = nil }
    agents = next
  }

  func focus(_ agent: Agent) {
    Task {
      _ = await run(herdrAppPath, ["do", "agent.focus", "--terminal", agent.id])
      _ = try? await NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: "/Applications/Herdr.app"), configuration: .init())
    }
    hovering = false
  }
}

// MARK: - Drawing the island

// Flush with the top of the screen, little concave "ears" where it meets the bezel, round below — like the notch.
struct NotchShape: Shape {
  var bottom: CGFloat
  var animatableData: CGFloat { get { bottom } set { bottom = newValue } }

  func path(in r: CGRect) -> Path {
    let ear: CGFloat = 6, b = min(bottom, r.height / 2)
    var p = Path()
    p.move(to: CGPoint(x: r.minX, y: r.minY))
    p.addQuadCurve(to: CGPoint(x: r.minX + ear, y: r.minY + ear), control: CGPoint(x: r.minX + ear, y: r.minY))
    p.addLine(to: CGPoint(x: r.minX + ear, y: r.maxY - b))
    p.addQuadCurve(to: CGPoint(x: r.minX + ear + b, y: r.maxY), control: CGPoint(x: r.minX + ear, y: r.maxY))
    p.addLine(to: CGPoint(x: r.maxX - ear - b, y: r.maxY))
    p.addQuadCurve(to: CGPoint(x: r.maxX - ear, y: r.maxY - b), control: CGPoint(x: r.maxX - ear, y: r.maxY))
    p.addLine(to: CGPoint(x: r.maxX - ear, y: r.minY + ear))
    p.addQuadCurve(to: CGPoint(x: r.maxX, y: r.minY), control: CGPoint(x: r.maxX - ear, y: r.minY))
    p.closeSubpath()
    return p
  }
}

let claudeOrange = Color(red: 0.85, green: 0.47, blue: 0.34)
let blockedOrange = Color(red: 1.0, green: 0.62, blue: 0.04)
let doneGreen = Color(red: 0.2, green: 0.84, blue: 0.29)

struct Spinner: View {
  var color: Color
  var body: some View {
    TimelineView(.animation) { t in
      Circle().trim(from: 0.12, to: 0.82)
        .stroke(color, style: StrokeStyle(lineWidth: 2, lineCap: .round))
        .rotationEffect(.degrees(t.date.timeIntervalSinceReferenceDate * 400))
    }
    .frame(width: 13, height: 13)
  }
}

struct AgentIcon: View {
  let app: String
  var body: some View {
    Group {
      switch app {
      case "claude-code", "claude": Text("✻").font(.system(size: 17, weight: .bold)).foregroundStyle(claudeOrange)
      case "codex": Image(systemName: "chevron.left.forwardslash.chevron.right").font(.system(size: 11, weight: .bold)).foregroundStyle(.white.opacity(0.8))
      default: Image(systemName: "sparkle").font(.system(size: 12, weight: .semibold)).foregroundStyle(.white.opacity(0.8))
      }
    }
    .frame(width: 18, height: 18)
  }
}

struct Pulse: ViewModifier {
  func body(content: Content) -> some View {
    content.phaseAnimator([0.65, 1.0]) { view, phase in view.opacity(phase) } animation: { _ in .easeInOut(duration: 0.8) }
  }
}

struct IslandView: View {
  let island: Island
  let notch: CGSize
  static let wing: CGFloat = 78
  static let expandedWidth: CGFloat = 470
  static let padX: CGFloat = 16

  static func size(for island: Island, notch: CGSize) -> CGSize {
    if island.hovering {
      let rows = max(1, island.active.count + (island.finished == nil ? 0 : 1))
      return CGSize(width: max(expandedWidth, notch.width + 2 * wing) + 2 * padX, height: notch.height + 14 + CGFloat(rows) * 50)
    }
    return island.lead == nil || island.tucked ? notch : CGSize(width: notch.width + 2 * (wing + padX), height: notch.height)
  }

  var body: some View {
    let size = Self.size(for: island, notch: notch)
    VStack(spacing: 0) {
      compact.frame(height: notch.height)
      if island.hovering { list.transition(.opacity.combined(with: .scale(scale: 0.96, anchor: .top))) }
    }
    .frame(width: max(0, size.width - 2 * Self.padX), height: size.height, alignment: .top)
    .padding(.horizontal, Self.padX)
    .background(NotchShape(bottom: island.hovering ? 24 : 12).fill(.black))
    .clipShape(NotchShape(bottom: island.hovering ? 24 : 12))
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    .animation(.spring(response: 0.42, dampingFraction: 0.78), value: size)
    .animation(.spring(response: 0.42, dampingFraction: 0.78), value: island.hovering)
    .foregroundStyle(.white)
  }

  @ViewBuilder var compact: some View {
    if let lead = island.lead, !island.tucked {
      HStack(spacing: 0) {
        HStack(spacing: 6) {
          leading(lead)
          if island.active.count > 1 {
            Text("\(island.active.count)").font(.system(size: 10, weight: .bold)).padding(.horizontal, 5).padding(.vertical, 1)
              .background(Capsule().fill(.white.opacity(0.18)))
          }
        }
        .padding(.leading, 10).frame(width: Self.wing, alignment: .leading)
        Spacer(minLength: notch.width)
        trailing(lead).padding(.trailing, 10).frame(width: Self.wing, alignment: .trailing)
      }
      .transition(.opacity)
    } else {
      Color.clear
    }
  }

  @ViewBuilder func leading(_ a: Agent) -> some View {
    switch a.status {
    case "working": Spinner(color: claudeOrange)
    case "blocked": Circle().fill(blockedOrange).frame(width: 9, height: 9).modifier(Pulse())
    default: Image(systemName: "checkmark.circle.fill").font(.system(size: 13, weight: .semibold)).foregroundStyle(doneGreen)
    }
  }

  @ViewBuilder func trailing(_ a: Agent) -> some View {
    switch a.status {
    case "working": Text(a.verb ?? "Working").font(.system(size: 11.5, weight: .semibold)).foregroundStyle(claudeOrange).lineLimit(1).modifier(Pulse())
    case "blocked": Text("Needs you").font(.system(size: 11.5, weight: .semibold)).foregroundStyle(blockedOrange).lineLimit(1)
    default: Text("Done").font(.system(size: 11.5, weight: .semibold)).foregroundStyle(doneGreen)
    }
  }

  var list: some View {
    VStack(spacing: 4) {
      let rows = island.active + (island.finished.map { [$0] } ?? [])
      if rows.isEmpty {
        Text("No agents running").font(.system(size: 12)).foregroundStyle(.white.opacity(0.5)).frame(height: 46)
      }
      ForEach(rows) { a in
        Button { island.focus(a) } label: { row(a) }.buttonStyle(RowStyle())
      }
    }
    .padding(.horizontal, 8).padding(.top, 6).padding(.bottom, 8)
  }

  func row(_ a: Agent) -> some View {
    HStack(spacing: 10) {
      AgentIcon(app: a.app)
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 6) {
          Text(a.name).font(.system(size: 12.5, weight: .semibold))
          trailing(a)
          if let d = a.detail { Text(d).font(.system(size: 11)).foregroundStyle(.white.opacity(0.45)).lineLimit(1) }
          Spacer(minLength: 0)
          Text(a.place).font(.system(size: 11)).foregroundStyle(.white.opacity(0.4)).lineLimit(1)
        }
        Text(a.action ?? (a.status == "blocked" ? "Waiting for your answer" : "Working…"))
          .font(.system(size: 11.5)).foregroundStyle(.white.opacity(0.7)).lineLimit(1).truncationMode(.tail)
      }
    }
    .padding(.horizontal, 10).frame(height: 46).contentShape(Rectangle())
  }
}

struct RowStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    RowBody(configuration: configuration)
  }
  struct RowBody: View {
    let configuration: Configuration
    @State private var over = false
    var body: some View {
      configuration.label
        .background(RoundedRectangle(cornerRadius: 12).fill(.white.opacity(configuration.isPressed ? 0.16 : over ? 0.09 : 0)))
        .onHover { over = $0 }
    }
  }
}

// MARK: - The window in the notch

// Switching desktops slides every window with its desktop, even ones on all desktops, which gives the island away.
// A private space of its own, shown above all desktops, keeps it still like the hardware notch (as boring.notch does).
// Undocumented SkyLight calls: if a macOS update removes them, the island still works, it just slides again.
typealias CGSConnectionID = UInt
typealias CGSSpaceID = UInt64
@_silgen_name("_CGSDefaultConnection") func _CGSDefaultConnection() -> CGSConnectionID
@_silgen_name("CGSSpaceCreate") func CGSSpaceCreate(_ cid: CGSConnectionID, _ flag: Int, _ options: NSDictionary?) -> CGSSpaceID
@_silgen_name("CGSSpaceSetAbsoluteLevel") func CGSSpaceSetAbsoluteLevel(_ cid: CGSConnectionID, _ space: CGSSpaceID, _ level: Int)
@_silgen_name("CGSShowSpaces") func CGSShowSpaces(_ cid: CGSConnectionID, _ spaces: NSArray)
@_silgen_name("CGSAddWindowsToSpaces") func CGSAddWindowsToSpaces(_ cid: CGSConnectionID, _ windows: NSArray, _ spaces: NSArray)

@MainActor func pinAboveDesktops(_ window: NSWindow) -> CGSSpaceID {
  let cid = _CGSDefaultConnection()
  let space = CGSSpaceCreate(cid, 1, nil)   // flag 1, or Finder draws desktop icons into it
  CGSSpaceSetAbsoluteLevel(cid, space, Int(Int32.max))
  CGSShowSpaces(cid, [space] as NSArray)
  CGSAddWindowsToSpaces(cid, [window.windowNumber] as NSArray, [space] as NSArray)
  return space
}

@MainActor final class Controller {
  let island = Island()
  let panel: NSPanel
  var notchRect = CGRect.zero   // screen coordinates of the hardware notch (or a stand-in)
  var timer: Timer?

  init() {
    panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.level = .statusBar
    panel.collectionBehavior = [.canJoinAllSpaces, .stationary, .fullScreenAuxiliary, .ignoresCycle]
    panel.ignoresMouseEvents = true
    place()
    panel.contentView = NSHostingView(rootView: IslandView(island: island, notch: notchRect.size))
    panel.orderFrontRegardless()
    let space = pinAboveDesktops(panel)
    Logger(subsystem: "local.herdr.notch", category: "window").notice("pinned to private space \(space, privacy: .public)")
    island.start()
    NotificationCenter.default.addObserver(forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main) { [weak self] _ in
      MainActor.assumeIsolated { self?.replace() }
    }
    // The pointer decides hover and whether clicks reach the island; polling is simpler than event monitors.
    timer = Timer.scheduledTimer(withTimeInterval: 1.0 / 30, repeats: true) { [weak self] _ in
      MainActor.assumeIsolated { self?.track() }
    }
  }

  func place() {
    let screen = NSScreen.screens.first { $0.safeAreaInsets.top > 0 } ?? NSScreen.main ?? NSScreen.screens[0]
    let f = screen.frame
    if let l = screen.auxiliaryTopLeftArea, let r = screen.auxiliaryTopRightArea, screen.safeAreaInsets.top > 0 {
      notchRect = CGRect(x: f.minX + l.maxX, y: f.maxY - screen.safeAreaInsets.top, width: r.minX - l.maxX, height: screen.safeAreaInsets.top)
    } else {
      let h = NSStatusBar.system.thickness
      notchRect = CGRect(x: f.midX - 90, y: f.maxY - h, width: 180, height: h)
    }
    let w: CGFloat = 560, h: CGFloat = 340
    panel.setFrame(CGRect(x: notchRect.midX - w / 2, y: f.maxY - h, width: w, height: h), display: true)
  }

  func replace() {
    place()
    panel.contentView = NSHostingView(rootView: IslandView(island: island, notch: notchRect.size))
  }

  func track() {
    let size = IslandView.size(for: island, notch: notchRect.size)
    let rect = CGRect(x: notchRect.midX - size.width / 2, y: notchRect.maxY - size.height, width: size.width, height: size.height)
    let m = NSEvent.mouseLocation
    let inside = island.hovering ? rect.insetBy(dx: -4, dy: -4).contains(m) : notchRect.insetBy(dx: -4, dy: -4).contains(m)
    let tucked = !inside && m.y >= notchRect.minY && abs(m.x - notchRect.midX) < 600
    if inside != island.hovering { island.hovering = inside }
    if tucked != island.tucked { island.tucked = tucked }
    panel.ignoresMouseEvents = !inside
  }
}

// `HerdrNotch --self-test <dir>`: checks the screen parser, then draws each state to <dir>/island-*.png.
@MainActor func selfTest(_ dir: String) {
  let s = parseScreen("⏺ Reading the files\n  ⎿  $ ls\n\n✻ Whirring… (17s · ↓ 1.3k tokens · esc to interrupt)\n❯\n  ⏵⏵ auto mode on · esc to interrupt")
  precondition(s?.verb == "Whirring…" && s?.detail == "17s · ↓ 1.3k tokens" && s?.action == "Reading the files", "parseScreen: \(String(describing: s))")
  precondition(parseScreen("$ ls\nfoo") == nil)
  let notch = CGSize(width: 185, height: 32)
  let working = Agent(id: "t1", app: "claude-code", status: "working", place: "~ / 1", verb: "Whirring…", detail: "1m 6s · ↓ 6.9k tokens", action: "Adding the notch to the layout")
  let blocked = Agent(id: "t2", app: "codex", status: "blocked", place: "myapp / 2")
  let states: [(String, [Agent], Bool)] = [("compact", [working], false), ("blocked", [working, blocked], false), ("expanded", [working, blocked], true), ("idle", [], false)]
  for (name, agents, hovering) in states {
    let island = Island()
    island.agents = agents
    island.hovering = hovering
    let view = IslandView(island: island, notch: notch).frame(width: 560, height: 200).background(Color(white: 0.35))
    let renderer = ImageRenderer(content: view)
    renderer.scale = 2
    guard let image = renderer.nsImage, let tiff = image.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) else { fatalError("render \(name)") }
    try! png.write(to: URL(fileURLWithPath: "\(dir)/island-\(name).png"))
  }
  print("self-test ok")
}

@main struct HerdrNotch {
  static func main() {
    if let i = CommandLine.arguments.firstIndex(of: "--self-test") {
      MainActor.assumeIsolated { selfTest(CommandLine.arguments.count > i + 1 ? CommandLine.arguments[i + 1] : ".") }
      return
    }
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    MainActor.assumeIsolated {
      let controller = Controller()
      withExtendedLifetime(controller) { app.run() }
    }
  }
}

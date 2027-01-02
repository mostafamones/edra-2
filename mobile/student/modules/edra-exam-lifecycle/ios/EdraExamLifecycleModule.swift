import CallKit
import ExpoModulesCore
import LocalAuthentication
import UIKit

/// Evidence for one exam absence. It can only exempt an absence or leave it unclassified; nothing here ever
/// counts a departure. `lockDetectable` is true only when a lock would have been seen: the device has a passcode
/// (otherwise iOS never reports a lock) and the app stayed running for the lock settle window (a suspended app
/// misses `protectedDataWillBecomeUnavailable`, which iOS posts about 10 s after locking). A short background
/// task keeps the app alive for that window. Also keeps the screen awake while answering.
public final class EdraExamLifecycleModule: Module {
  private let state = AbsenceState()
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("EdraExamLifecycle")

    OnCreate {
      let center = NotificationCenter.default
      let state = self.state
      observers.append(center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in
        state.begin()
      })
      observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
        state.enteredBackground()
      })
      observers.append(center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
        state.becameActive()
      })
      observers.append(center.addObserver(forName: UIApplication.protectedDataWillBecomeUnavailableNotification, object: nil, queue: .main) { _ in
        state.markLocked()
      })
    }

    OnDestroy {
      for observer in observers { NotificationCenter.default.removeObserver(observer) }
      observers.removeAll()
      state.stopTask()
      DispatchQueue.main.async { UIApplication.shared.isIdleTimerDisabled = false }
    }

    // iOS starts the absence natively (willResignActive) when armed by setKeepAwake(true); if JS calls
    // beginAbsence() after a lifecycle transition, arm and start tracking immediately so evidence is never missed.
    Function("beginAbsence") {
      DispatchQueue.main.async {
        self.state.armAndBeginIfNeeded()
      }
    }

    AsyncFunction("endAbsence") { () -> [String: Bool] in
      self.state.end()
    }.runOnQueue(.main)

    Function("setKeepAwake") { (on: Bool) in
      DispatchQueue.main.async {
        UIApplication.shared.isIdleTimerDisabled = on
        self.state.setArmed(on)
      }
    }
  }
}

/// Main-queue state for the current absence.
private final class AbsenceState: NSObject, CXCallObserverDelegate {
  /// Protected data becomes unavailable about 10 s after a lock; wait a margin beyond it.
  private static let settleSeconds: TimeInterval = 12

  private let calls = CXCallObserver()
  private var armed = false
  private var tracked = false
  private var backgrounded = false
  /// The absence ended natively; its evidence waits for `end()` but a new absence starts fresh.
  private var returned = false
  private var passcode = false
  private var settled = false
  private var locked = false
  private var call = false
  private var generation = 0
  private var task: UIBackgroundTaskIdentifier = .invalid

  override init() {
    super.init()
    calls.setDelegate(self, queue: .main)
  }

  func setArmed(_ on: Bool) {
    armed = on
    // Never wipe an in-progress or returned absence before endAbsence() reads it; only release idle state.
    if !on && !tracked { stopTask() }
  }

  func armAndBeginIfNeeded() {
    armed = true
    if !tracked || returned { begin() }
    if UIApplication.shared.applicationState == .background && !backgrounded {
      enteredBackground()
    }
  }

  /// willResignActive: a prompt, Control Center or the start of a real absence. Reset only when no absence is open.
  func begin() {
    guard armed else { return }
    if tracked && !returned { return }
    if returned { reset() }
    tracked = true
    settled = false
    generation += 1
    passcode = LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil)
    locked = !UIApplication.shared.isProtectedDataAvailable
    call = activeCall()
  }

  func enteredBackground() {
    guard armed else { return }
    if !tracked { begin() }
    backgrounded = true
    stopTask()
    let current = generation
    task = UIApplication.shared.beginBackgroundTask(withName: "EdraExamLifecycle") { [weak self] in self?.stopTask() }
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settleSeconds) { [weak self] in
      // Only a live background task proves the app ran for the whole window. A block that fires late after a
      // suspension finds the task already expired (invalid) and settles nothing.
      guard let self, self.generation == current, self.tracked, !self.returned, self.task != .invalid else { return }
      // Still running past the window: a lock would have been reported by now.
      self.settled = true
      self.stopTask()
    }
  }

  /// Back from `inactive` only (a prompt, Control Center): no absence opened, so forget what was gathered.
  func becameActive() {
    if backgrounded { returned = true } else { reset() }
  }

  func markLocked() {
    locked = true
  }

  func end() -> [String: Bool] {
    let result = [
      "tracked": tracked,
      "lockDetectable": locked || (passcode && settled),
      "locked": locked,
      "call": call || activeCall(),
    ]
    reset()
    return result
  }

  private func reset() {
    tracked = false
    backgrounded = false
    returned = false
    settled = false
    locked = false
    call = false
    generation += 1
    stopTask()
  }

  func stopTask() {
    if task != .invalid {
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
  }

  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    if tracked && !call.hasEnded { self.call = true }
  }

  private func activeCall() -> Bool {
    calls.calls.contains { !$0.hasEnded }
  }
}

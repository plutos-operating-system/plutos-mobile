// The phone's push address on the iPhone: an APNs device token, and the
// permission to show notifications. Apple's own push service, no Firebase.
//
// The address is asked for every time and never kept here or logged (Apple says
// to register at every launch). It arrives in AppDelegate, which hands it here.
//
// JS reaches it as NativeModules.PushToken (see src/native/pushToken.ts). token()
// rejects with exactly E_OTHER; every iPhone can get an address, so never
// E_UNSUPPORTED. Pushes are "time sensitive" (Plutos.entitlements), so a question
// gets through Focus; the person can turn that off in Settings.
import Foundation
import React
import UIKit
import UserNotifications

@objc(PushToken)
final class PushToken: NSObject {
  /// How long token() waits for Apple before giving up.
  private static let waitSeconds: TimeInterval = 30

  /// token() calls waiting for Apple's answer; one registration answers them all.
  private static let lock = NSLock()
  private static var waiting: [Waiter] = []

  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(permission:reject:)
  func permission(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      resolve(Self.name(of: settings.authorizationStatus))
    }
  }

  /// Shows the system prompt the first time; after that, iOS answers without asking.
  @objc(request:reject:)
  func request(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    let center = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.alert, .sound]) { _, _ in
      center.getNotificationSettings { settings in
        resolve(Self.name(of: settings.authorizationStatus))
      }
    }
  }

  @objc(token:reject:)
  func token(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    let waiter = Waiter(resolve: resolve, reject: reject)
    Self.lock.lock()
    Self.waiting.append(waiter)
    Self.lock.unlock()
    DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
    DispatchQueue.global().asyncAfter(deadline: .now() + Self.waitSeconds) {
      Self.lock.lock()
      Self.waiting.removeAll { $0 === waiter }
      Self.lock.unlock()
      waiter.settle(nil)
    }
  }

  /// APNs has no way to delete an address. The computer forgets it when the phone
  /// is removed, and the app sends it nowhere else, so there is nothing to do.
  @objc(remove:reject:)
  func remove(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    resolve(nil)
  }

  @objc(clearShown:reject:)
  func clearShown(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
    resolve(nil)
  }

  // MARK: - From AppDelegate

  static func didRegister(deviceToken: Data) {
    finish(deviceToken.map { String(format: "%02x", $0) }.joined())
  }

  static func didFailToRegister() {
    finish(nil)
  }

  private static func finish(_ token: String?) {
    lock.lock()
    let all = waiting
    waiting = []
    lock.unlock()
    for waiter in all { waiter.settle(token) }
  }

  private static func name(of status: UNAuthorizationStatus) -> String {
    switch status {
    case .authorized, .provisional, .ephemeral: return "granted"
    case .notDetermined: return "undetermined"
    case .denied: return "denied"
    @unknown default: return "denied"
    }
  }

  /// One token() call: settles once, with the address or E_OTHER.
  private final class Waiter {
    private let resolve: RCTPromiseResolveBlock
    private let reject: RCTPromiseRejectBlock
    private let lock = NSLock()
    private var done = false

    init(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
      self.resolve = resolve
      self.reject = reject
    }

    func settle(_ token: String?) {
      lock.lock()
      let first = !done
      done = true
      lock.unlock()
      guard first else { return }
      if let token, !token.isEmpty {
        resolve(token)
      } else {
        reject("E_OTHER", "No notification address this time.", nil)
      }
    }
  }
}

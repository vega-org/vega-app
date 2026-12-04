import Foundation

enum VegaPlaybackPolicy {
  static func sameMedia(_ lhs: NSDictionary, _ rhs: NSDictionary?) -> Bool {
    guard let rhs else { return false }
    let keys = ["uri", "type", "headers", "startPosition"]
    func identity(_ value: NSDictionary) -> NSDictionary {
      var result: [String: Any] = [:]
      for key in keys { if let item = value[key] { result[key] = item } }
      return result as NSDictionary
    }
    return identity(lhs).isEqual(identity(rhs))
  }
  static func sameSubtitles(_ lhs: NSDictionary, _ rhs: NSDictionary?) -> Bool {
    let left = lhs["textTracks"] as? NSArray ?? []
    let right = rhs?["textTracks"] as? NSArray ?? []
    return left.isEqual(right)
  }
  static func trackOrdinal(_ value: Any?, count: Int) -> Int? {
    let index: Int?
    if let text = value as? String { index = Int(text) }
    else if let number = value as? NSNumber, number.doubleValue.isFinite,
      number.doubleValue >= 0, number.doubleValue < Double(count),
      number.doubleValue.rounded() == number.doubleValue { index = number.intValue }
    else { index = nil }
    guard let index, index >= 0, index < count else { return nil }
    return index
  }
}

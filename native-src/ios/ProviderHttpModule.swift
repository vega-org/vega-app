import Foundation
import React

// Each request uses an isolated session. Cookies and redirect decisions belong
// to the existing per-provider JS sandbox, never the shared iOS cookie jar.
private final class ProviderRequest: NSObject, URLSessionDataDelegate {
  let resolve: RCTPromiseResolveBlock
  let reject: RCTPromiseRejectBlock
  let finished: () -> Void
  var session: URLSession!
  var task: URLSessionDataTask?
  var response: HTTPURLResponse?
  var data = Data()
  var settled = false
  static let limit = 32 * 1024 * 1024
  private static let httpDateFormatter: DateFormatter = {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(secondsFromGMT: 0)
    formatter.dateFormat = "EEE, dd MMM yyyy HH:mm:ss 'GMT'"
    return formatter
  }()
  init(resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock, finished: @escaping () -> Void) {
    self.resolve = resolve; self.reject = reject; self.finished = finished
  }
  func start(_ request: URLRequest) {
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil; config.httpShouldSetCookies = false; config.urlCache = nil
    config.timeoutIntervalForRequest = request.timeoutInterval
    config.timeoutIntervalForResource = request.timeoutInterval
    session = URLSession(configuration: config, delegate: self, delegateQueue: ProviderHttpModule.workQueue)
    task = session.dataTask(with: request); task?.resume()
  }
  func cancel() { fail("FETCH_ABORTED", "Provider request aborted") }
  func fail(_ code: String, _ message: String) {
    guard !settled else { return }; settled = true
    task?.cancel(); session?.invalidateAndCancel(); reject(code, message, nil); finished()
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil) // JS validates every redirect before making a new request.
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    guard response.expectedContentLength <= Int64(Self.limit) else {
      completionHandler(.cancel); fail("FETCH_ERROR", "Provider response is too large"); return
    }
    self.response = response as? HTTPURLResponse; completionHandler(.allow)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive chunk: Data) {
    guard data.count + chunk.count <= Self.limit else { fail("FETCH_ERROR", "Provider response is too large"); return }
    data.append(chunk)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard !settled else { return }
    if let error = error { fail("FETCH_ERROR", error.localizedDescription); return }
    guard let response = response, let url = response.url else { fail("FETCH_ERROR", "No HTTP response"); return }
    settled = true
    var fields: [String: String] = [:]
    for (key, value) in response.allHeaderFields { fields[String(describing: key)] = String(describing: value) }
    let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: url).map { cookie -> [String] in
      var value = "\(cookie.name)=\(cookie.value); Path=\(cookie.path); Domain=\(cookie.domain)"
      if cookie.isSecure { value += "; Secure" }
      if cookie.isHTTPOnly { value += "; HttpOnly" }
      if let expires = cookie.expiresDate { value += "; Expires=" + Self.httpDateFormatter.string(from: expires) }
      return [url.absoluteString, value]
    }
    resolve(["status": response.statusCode, "statusText": HTTPURLResponse.localizedString(forStatusCode: response.statusCode), "url": url.absoluteString, "headers": fields.map { [$0.key, $0.value] }, "cookies": cookies, "bodyBase64": data.base64EncodedString()])
    session.finishTasksAndInvalidate(); finished()
  }
}
@objc(ProviderHttpModule)
final class ProviderHttpModule: NSObject {
  fileprivate static let workDispatchQueue = DispatchQueue(label: "vega.ios.providerHttp", qos: .userInitiated)
  fileprivate static let workQueue: OperationQueue = {
    let queue = OperationQueue()
    queue.name = "vega.ios.providerHttp"
    queue.maxConcurrentOperationCount = 1
    queue.underlyingQueue = workDispatchQueue
    return queue
  }()
  private var requests: [String: ProviderRequest] = [:]
  @objc static func requiresMainQueueSetup() -> Bool { false }
  @objc func cancel(_ requestId: String) { Self.workDispatchQueue.async { self.requests[requestId]?.cancel() } }
  @objc func fetch(_ value: String, options: NSDictionary, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    Self.workDispatchQueue.async {
      guard let url = URL(string: value), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.user == nil, url.password == nil else { reject("FETCH_ERROR", "Invalid provider URL", nil); return }
      var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: min(max((options["timeoutMs"] as? Double ?? 30000) / 1000, 1), 120))
      request.httpMethod = (options["method"] as? String ?? "GET").uppercased()
      for pair in options["headers"] as? [[String]] ?? [] where pair.count >= 2 {
        if pair[0].contains("\r") || pair[0].contains("\n") || pair[1].contains("\r") || pair[1].contains("\n") { reject("FETCH_ERROR", "Invalid header", nil); return }
        request.addValue(pair[1], forHTTPHeaderField: pair[0])
      }
      if let encoded = options["bodyBase64"] as? String {
        guard let body = Data(base64Encoded: encoded) else { reject("FETCH_ERROR", "Invalid request body", nil); return }; request.httpBody = body
      } else if let text = options["bodyText"] as? String { request.httpBody = Data(text.utf8) }
      let id = options["requestId"] as? String ?? UUID().uuidString
      self.requests[id]?.cancel()
      let transaction = ProviderRequest(resolve: resolve, reject: reject, finished: { [weak self] in self?.requests.removeValue(forKey: id) })
      self.requests[id] = transaction; transaction.start(request)
    }
  }
}

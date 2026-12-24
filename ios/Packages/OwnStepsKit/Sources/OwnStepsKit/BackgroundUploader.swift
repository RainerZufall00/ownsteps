import Foundation

/// Uploads through a background `URLSession`: they keep running when the
/// app is suspended or the phone is in a pocket ([D20] / Q4 a), and iOS
/// relaunches the app when they finish.
public final class BackgroundUploader: NSObject, UploadTransport, URLSessionDataDelegate, @unchecked Sendable {
    /// The app's own session.
    public static let sessionIdentifier = "ownsteps.uploads"
    /// Prefix of the Share Extension's sessions – one per share, so the
    /// extension and the app never use the same session at the same time.
    public static let shareSessionPrefix = "ownsteps.share."

    public let identifier: String
    private let sharedContainerIdentifier: String?

    /// Set by the app; receives every finished upload.
    public var onCompletion: (@Sendable (String, Int?, Data?, (any Error)?) -> Void)?
    /// Progress per upload ID, 0…1 – at most once per whole percent.
    public var onProgress: (@Sendable (String, Double) -> Void)?
    /// Called once the events iOS woke the app for are delivered.
    public var onEventsFinished: (@Sendable () -> Void)?

    private let lock = NSLock()
    private var responses: [Int: Data] = [:]
    /// The last whole percent reported per upload.
    private var reportedPercent: [String: Int] = [:]
    private var partProgress = PartProgress()
    /// From the app delegate when iOS wakes the app for this session.
    private var eventsCompletion: (@Sendable () -> Void)?
    /// The session may deliver its events before the app delegate's
    /// completion handler reaches us; then it's called on arrival.
    private var eventsFinishedEarly = false

    private lazy var session: URLSession = {
        let configuration = URLSessionConfiguration.background(withIdentifier: identifier)
        // The user asked for it – don't wait for Wi-Fi and a charger.
        configuration.isDiscretionary = false
        configuration.sessionSendsLaunchEvents = true
        // An extension's session needs this to upload from the app group.
        configuration.sharedContainerIdentifier = sharedContainerIdentifier
        return URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    }()

    public init(identifier: String = BackgroundUploader.sessionIdentifier, sharedContainerIdentifier: String? = nil) {
        self.identifier = identifier
        self.sharedContainerIdentifier = sharedContainerIdentifier
        super.init()
    }

    /// Reconnects to uploads that ran while the app wasn't.
    public func activate() {
        _ = session
    }

    /// Lets running uploads finish, then lets go of the session.
    public func finish() {
        session.finishTasksAndInvalidate()
    }

    /// Hands over iOS's completion handler for a background wake-up. Safe
    /// in either order with the session's own "events delivered".
    public func handleEventsCompletion(_ completion: @escaping @Sendable () -> Void) {
        let callNow = lock.withLock {
            if eventsFinishedEarly {
                eventsFinishedEarly = false
                return true
            }
            eventsCompletion = completion
            return false
        }
        if callNow { finishEvents(completion) }
    }

    /// Whether iOS still waits for this session's events to be handled.
    public var isAwaitingEvents: Bool { lock.withLock { eventsCompletion != nil } }

    private func finishEvents(_ completion: @escaping @Sendable () -> Void) {
        DispatchQueue.main.async { [self] in
            completion()
            onEventsFinished?()
        }
    }

    public func start(_ jobs: [UploadJob]) async {
        let tasks = jobs.map { job in
            let task = session.uploadTask(with: job.request, fromFile: job.bodyFile)
            task.taskDescription = job.id
            return task
        }
        // Only once all exist: the first part to finish must see the others.
        tasks.forEach { $0.resume() }
    }

    public func activeUploadIDs() async -> Set<String> {
        let tasks = await session.allTasks
        return Set(tasks.filter { $0.state == .running || $0.state == .suspended }.compactMap(\.taskDescription))
    }

    // MARK: URLSessionDataDelegate

    public func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        lock.withLock { responses[dataTask.taskIdentifier, default: Data()].append(data) }
    }

    public func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64,
        totalBytesExpectedToSend: Int64
    ) {
        guard let id = task.taskDescription, totalBytesExpectedToSend > 0 else { return }
        // URLSession reports every few kilobytes – hundreds of times a second
        // on a fast line. Passed on as they came, they flooded the main
        // thread with view updates until iOS killed the app for not
        // responding (0x8BADF00D while uploading photos).
        report(id, Double(totalBytesSent) / Double(totalBytesExpectedToSend))
    }

    private func report(_ id: String, _ fraction: Double) {
        let uploadID = UploadPartID.uploadID(of: id)
        let progress: Double? = lock.withLock {
            var total = fraction
            if let part = UploadPartID(id) {
                total = partProgress.report(part, fraction)
            } else if partProgress.isTracking(id) {
                // The short request after the last part; the bar stays full.
                return nil
            }
            let percent = Int(total * 100)
            guard reportedPercent[uploadID] != percent else { return nil }
            reportedPercent[uploadID] = percent
            return total
        }
        if let progress { onProgress?(uploadID, progress) }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        let body = lock.withLock { responses.removeValue(forKey: task.taskIdentifier) }
        guard let id = task.taskDescription else { return }
        let status = (task.response as? HTTPURLResponse)?.statusCode
        if UploadPartID(id) == nil {
            lock.withLock {
                reportedPercent[id] = nil
                partProgress.forget(id)
            }
        } else if let status, (200..<300).contains(status) {
            // Finished while the app wasn't running, it never reported.
            report(id, 1)
        }
        onCompletion?(id, status, body, error)
    }

    public func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        let completion = lock.withLock {
            let completion = eventsCompletion
            eventsCompletion = nil
            if completion == nil { eventsFinishedEarly = true }
            return completion
        }
        if let completion { finishEvents(completion) }
    }
}

/// The app's uploads: its own background session for everything it starts,
/// plus the sessions the Share Extension left running, which the app joins
/// to hear how those uploads ended.
public final class UploaderGroup: UploadTransport, @unchecked Sendable {
    public let main: BackgroundUploader
    private let sharedContainerIdentifier: String?
    private let lock = NSLock()
    private var extra: [String: BackgroundUploader] = [:]

    public var onCompletion: (@Sendable (String, Int?, Data?, (any Error)?) -> Void)? {
        didSet { lock.withLock { ([main] + Array(extra.values)) }.forEach { $0.onCompletion = onCompletion } }
    }
    public var onProgress: (@Sendable (String, Double) -> Void)? {
        didSet { lock.withLock { ([main] + Array(extra.values)) }.forEach { $0.onProgress = onProgress } }
    }

    public init(sharedContainerIdentifier: String?) {
        self.sharedContainerIdentifier = sharedContainerIdentifier
        self.main = BackgroundUploader(sharedContainerIdentifier: sharedContainerIdentifier)
    }

    /// The uploader for a session, joining it if needed.
    @discardableResult
    public func uploader(for identifier: String) -> BackgroundUploader {
        if identifier == main.identifier { return main }
        return lock.withLock {
            if let existing = extra[identifier] { return existing }
            let uploader = BackgroundUploader(identifier: identifier, sharedContainerIdentifier: sharedContainerIdentifier)
            uploader.onCompletion = onCompletion
            uploader.onProgress = onProgress
            // Its last completions arrive before iOS's "all delivered".
            uploader.onEventsFinished = { [weak self] in
                Task { await self?.releaseIdleSessions() }
            }
            uploader.activate()
            extra[identifier] = uploader
            return uploader
        }
    }

    /// Lets go of share sessions with nothing left to do.
    public func releaseIdleSessions() async {
        let sessions = lock.withLock { extra }
        for (identifier, uploader) in sessions where await uploader.activeUploadIDs().isEmpty {
            // Only once iOS has delivered the session's events, if it was woken for them.
            guard !uploader.isAwaitingEvents else { continue }
            uploader.finish()
            _ = lock.withLock { extra.removeValue(forKey: identifier) }
        }
    }

    public func start(_ jobs: [UploadJob]) async {
        await main.start(jobs)
    }

    public func activeUploadIDs() async -> Set<String> {
        var ids = await main.activeUploadIDs()
        for uploader in lock.withLock({ Array(extra.values) }) {
            ids.formUnion(await uploader.activeUploadIDs())
        }
        return ids
    }
}

import CoreLocation
import Foundation
import GRDB
import ImageIO
import Testing
import UniformTypeIdentifiers
@testable import OwnStepsKit

// MARK: Media preparation

/// An HEIC like the iPhone writes it, with GPS, capture time and orientation.
func makeHEIC(gps: CLLocationCoordinate2D?, orientation: Int = 6) throws -> Data {
    let width = 64, height = 48
    let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    )!
    context.setFillColor(CGColor(red: 0.2, green: 0.5, blue: 0.8, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let image = context.makeImage()!

    let output = NSMutableData()
    let destination = try #require(CGImageDestinationCreateWithData(output, UTType.heic.identifier as CFString, 1, nil))
    var properties: [CFString: Any] = [
        kCGImagePropertyOrientation: orientation,
        kCGImagePropertyExifDictionary: [kCGImagePropertyExifDateTimeOriginal: "2027:07:03 18:30:00"],
    ]
    if let gps {
        properties[kCGImagePropertyGPSDictionary] = MediaPreparation.gpsDictionary(
            for: CLLocation(latitude: gps.latitude, longitude: gps.longitude)
        )
    }
    CGImageDestinationAddImage(destination, image, properties as CFDictionary)
    #expect(CGImageDestinationFinalize(destination))
    return output as Data
}

func properties(of data: Data) -> [CFString: Any] {
    let source = CGImageSourceCreateWithData(data as CFData, nil)!
    return CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as! [CFString: Any]
}

@Suite struct MediaPreparationTests {
    @Test func turnsHEICIntoJPEGKeepingTheMetadata() throws {
        let heic = try makeHEIC(gps: .init(latitude: 60.3913, longitude: -5.3221))
        let jpeg = try MediaPreparation.jpeg(from: heic)

        let source = try #require(CGImageSourceCreateWithData(jpeg as CFData, nil))
        #expect(CGImageSourceGetType(source) as String? == UTType.jpeg.identifier)
        let props = properties(of: jpeg)
        #expect(props[kCGImagePropertyOrientation] as? Int == 6)
        let exif = props[kCGImagePropertyExifDictionary] as? [CFString: Any]
        #expect(exif?[kCGImagePropertyExifDateTimeOriginal] as? String == "2027:07:03 18:30:00")
        let location = try #require(MediaPreparation.location(in: jpeg))
        #expect(abs(location.latitude - 60.3913) < 0.0001)
        #expect(abs(location.longitude + 5.3221) < 0.0001)
    }

    @Test func writesTheLibraryLocationIntoPhotosWithoutGPS() throws {
        let heic = try makeHEIC(gps: nil)
        #expect(MediaPreparation.location(in: heic) == nil)
        let jpeg = try MediaPreparation.jpeg(from: heic, location: CLLocation(latitude: -33.86, longitude: 151.21))
        let location = try #require(MediaPreparation.location(in: jpeg))
        #expect(abs(location.latitude + 33.86) < 0.0001)
        #expect(abs(location.longitude - 151.21) < 0.0001)
    }

    @Test func writesTheLibraryLocationIntoGPSDataWithoutAPosition() throws {
        let source = try #require(CGImageSourceCreateWithData(try makeHEIC(gps: nil) as CFData, nil))
        let stripped = NSMutableData()
        let destination = try #require(CGImageDestinationCreateWithData(stripped, UTType.jpeg.identifier as CFString, 1, nil))
        CGImageDestinationAddImageFromSource(destination, source, 0, [
            kCGImagePropertyGPSDictionary: [kCGImagePropertyGPSAltitude: 12.0, kCGImagePropertyGPSAltitudeRef: 0],
        ] as CFDictionary)
        #expect(CGImageDestinationFinalize(destination))
        #expect(properties(of: stripped as Data)[kCGImagePropertyGPSDictionary] != nil)

        let jpeg = try MediaPreparation.jpeg(from: stripped as Data, location: CLLocation(latitude: 60.39, longitude: 5.32))
        #expect(abs(try #require(MediaPreparation.location(in: jpeg)).latitude - 60.39) < 0.0001)
    }

    @Test func readsVideoRecordingLocations() {
        let bergen = MediaPreparation.coordinate(iso6709: "+60.3913+005.3221+012.000/")
        #expect(bergen?.latitude == 60.3913)
        #expect(bergen?.longitude == 5.3221)
        let sydney = MediaPreparation.coordinate(iso6709: "-33.8600+151.2100/")
        #expect(sydney?.latitude == -33.86)
        #expect(sydney?.longitude == 151.21)
        #expect(MediaPreparation.coordinate(iso6709: "nowhere") == nil)
    }

    @Test func keepsExistingGPSOverTheLibraryLocation() throws {
        let heic = try makeHEIC(gps: .init(latitude: 10, longitude: 20))
        let jpeg = try MediaPreparation.jpeg(from: heic, location: CLLocation(latitude: 50, longitude: 50))
        #expect(MediaPreparation.location(in: jpeg)?.latitude == 10)
    }

    @Test func rejectsData() {
        #expect(throws: MediaPreparation.Problem.unreadableImage) {
            try MediaPreparation.jpeg(from: Data("not an image".utf8))
        }
    }
}

// MARK: Multipart

@Suite struct MultipartBodyTests {
    @Test func writesFieldsAndFiles() throws {
        let dir = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let file = dir.appending(path: "a.jpg")
        try Data("JPEGDATA".utf8).write(to: file)

        let body = MultipartBody(boundary: "XYZ")
        let out = dir.appending(path: "body")
        let size = try body.write([
            .field(name: "clientUuid", value: "u-1"),
            .file(name: "file", fileName: "a.jpg", mime: "image/jpeg", url: file),
        ], to: out)

        let text = try String(contentsOf: out, encoding: .utf8)
        #expect(text == """
        --XYZ\r
        Content-Disposition: form-data; name="clientUuid"\r
        \r
        u-1\r
        --XYZ\r
        Content-Disposition: form-data; name="file"; filename="a.jpg"\r
        Content-Type: image/jpeg\r
        \r
        JPEGDATA\r
        --XYZ--\r

        """)
        #expect(size == Int64(text.utf8.count))
        #expect(body.contentType == "multipart/form-data; boundary=XYZ")
    }
}

// MARK: Queue

final class FakeTransport: UploadTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var _started: [(request: URLRequest, body: URL, id: String)] = []
    var active: Set<String> = []

    var started: [(request: URLRequest, body: URL, id: String)] { lock.withLock { _started } }

    func start(_ jobs: [UploadJob]) async {
        lock.withLock { _started += jobs.map { ($0.request, $0.bodyFile, $0.id) } }
    }

    func activeUploadIDs() async -> Set<String> { active }
}

/// A clock the test moves forward.
final class TestClock: @unchecked Sendable {
    var now: Date

    init(now: Date = Date(timeIntervalSince1970: 1_800_000_000)) {
        self.now = now
    }
}

let stepJSON = """
{"id":42,"tripId":1,"clientUuid":"x","body":"Fjords","placeName":null,"countryCode":null,
 "lat":null,"lon":null,"occurredAt":"2027-07-03T18:30:00.000Z","updatedAt":"2027-07-03T18:30:00.000Z",
 "photos":[],"comments":[]}
"""

@Suite struct QueueRecordTests {
    /// The queries filter by `account_id = uuidString` and compare dates as
    /// seconds – the records must be stored that way.
    @Test func storesUUIDsAsTextAndDatesAsSeconds() throws {
        let database = try AppDatabase.inMemory()
        let account = UUID()
        let step = PendingStep.new(
            accountID: account, tripID: 1, body: "Fjords", placeName: nil, lat: nil, lon: nil,
            occurredAt: Date(timeIntervalSince1970: 1_800_000_000), now: Date(timeIntervalSince1970: 1_800_000_100)
        )
        try database.queue.write { db in try step.insert(db) }
        let row = try database.queue.read { db in
            try Row.fetchOne(db, sql: "SELECT account_id, occurred_at FROM pending_step")
        }
        #expect(row?["account_id"] as String? == account.uuidString)
        #expect(row?["occurred_at"] as Double? == 1_800_000_000)
    }
}

@Suite(.serialized) struct UploadQueueTests {
    let account = UUID()
    let directory = FileManager.default.temporaryDirectory.appending(path: "queue-\(UUID().uuidString)")

    func media(_ name: String, video: Bool = false, caption: String? = nil) throws -> UploadQueue.NewMedia {
        let staging = FileManager.default.temporaryDirectory.appending(path: "staging-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        let file = staging.appending(path: video ? "\(name).mp4" : "\(name).jpg")
        try Data("bytes of \(name)".utf8).write(to: file)
        var poster: URL?
        if video {
            poster = staging.appending(path: "\(name)-poster.jpg")
            try Data("poster".utf8).write(to: poster!)
        }
        return .init(file: file, poster: poster, mime: video ? "video/mp4" : "image/jpeg",
                     durationMs: video ? 5000 : nil, assetID: "asset-\(name)", caption: caption)
    }

    func makeQueue(
        server: StubTransport, transport: FakeTransport, clock: TestClock, partsFrom: Int64 = 1 << 20
    ) throws -> UploadQueue {
        UploadQueue(
            database: try AppDatabase.inMemory(),
            directory: directory,
            transport: transport,
            partsFrom: partsFrom,
            now: { clock.now },
            clientFor: { _ in
                ServerClient(baseURL: URL(string: "https://trips.example.com")!, token: "osa_t", transport: server)
            }
        )
    }

    @Test func createsTheStepThenUploadsEachFile() async throws {
        let server = StubTransport()
        server.responses["createStep"] = (201, "application/json", stepJSON)
        let transport = FakeTransport()
        let queue = try makeQueue(server: server, transport: transport, clock: TestClock())

        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: " Fjords ", placeName: nil, lat: nil, lon: nil,
            occurredAt: Date(),
            legs: [.init(mode: .car, to: .init(name: "Kiel", lat: 54.32, lon: 10.13)), .init(mode: .ship)],
            media: [try media("a", caption: "Harbour"), try media("clip", video: true)]
        )
        var snapshot = try queue.snapshot(accountID: account, tripID: 1)
        #expect(snapshot.localSteps.count == 1)
        #expect(snapshot.localSteps[0].step.body == "Fjords")
        #expect(snapshot.localSteps[0].uploads.count == 2)

        await queue.process()

        #expect(server.requests.map(\.path) == ["/api/v1/trips/1/steps"])
        #expect(server.bodies["createStep"]?.contains("Kiel") == true)
        #expect(server.bodies["createStep"]?.contains("\"ship\"") == true)
        #expect(transport.started.count == 2)
        let first = transport.started[0]
        #expect(first.request.url?.path() == "/api/v1/steps/42/media")
        #expect(first.request.value(forHTTPHeaderField: "Authorization") == "Bearer osa_t")
        #expect(first.request.value(forHTTPHeaderField: "Content-Type")?.hasPrefix("multipart/form-data; boundary=") == true)

        // The photo's body carries its caption …
        let photoBody = try String(contentsOf: first.body, encoding: .utf8)
        #expect(photoBody.contains("name=\"caption\"\r\n\r\nHarbour"))

        // … the video's file, poster, duration and the client UUID.
        let videoBody = try String(contentsOf: transport.started[1].body, encoding: .utf8)
        #expect(videoBody.contains("bytes of clip"))
        #expect(videoBody.contains("name=\"poster\""))
        #expect(videoBody.contains("5000"))
        #expect(videoBody.contains(transport.started[1].id))
        #expect(!videoBody.contains("name=\"caption\""))
        // Both know their place, whichever arrives first.
        #expect(photoBody.contains("name=\"batchIndex\"\r\n\r\n0"))
        #expect(videoBody.contains("name=\"batchIndex\"\r\n\r\n1"))
        let batch = snapshot.localSteps[0].step.clientUUID
        #expect([photoBody, videoBody].allSatisfy { $0.contains("name=\"batch\"\r\n\r\n\(batch)") })

        snapshot = try queue.snapshot(accountID: account, tripID: 1)
        #expect(snapshot.localSteps.isEmpty)
        #expect(snapshot.uploadsByStepID[42]?.map(\.state) == [.uploading, .uploading])
    }

    @Test func knowsWhetherAnythingIsStillOnItsWay() async throws {
        let server = StubTransport()
        let queue = try makeQueue(server: server, transport: FakeTransport(), clock: TestClock())
        #expect(try queue.hasPending(accountID: account) == false)

        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: "Offline", placeName: nil, lat: nil, lon: nil,
            occurredAt: Date(), media: []
        )
        #expect(try queue.hasPending(accountID: account))
        #expect(try queue.hasPending(accountID: UUID()) == false)

        await queue.removeAll(for: account)
        #expect(try queue.hasPending(accountID: account) == false)
    }

    @Test func finishesSucceedsFailsAndRetries() async throws {
        let server = StubTransport()
        server.responses["createStep"] = (201, "application/json", stepJSON)
        let transport = FakeTransport()
        let clock = TestClock()
        let queue = try makeQueue(server: server, transport: transport, clock: clock)
        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: "x", placeName: nil, lat: nil, lon: nil,
            occurredAt: Date(), media: [try media("ok"), try media("big"), try media("flaky")]
        )
        await queue.process()
        let ids = transport.started.map(\.id)

        await queue.handleCompletion(
            uploadID: ids[0], statusCode: 201, body: Data(#"{"photo":{"id":7},"step":{}}"#.utf8), error: nil
        )
        await queue.handleCompletion(
            uploadID: ids[1], statusCode: 413,
            body: Data(#"{"type":"urn:ownsteps:problem:image_too_large","title":"","status":413,"code":"image_too_large"}"#.utf8),
            error: nil
        )
        await queue.handleCompletion(uploadID: ids[2], statusCode: nil, body: nil, error: URLError(.networkConnectionLost))

        let uploads = try #require(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42])
        #expect(uploads.count == 2)
        let failed = try #require(uploads.first { $0.id == ids[1] })
        #expect(failed.state == .failed)
        #expect(failed.lastError == "image_too_large")
        let retrying = try #require(uploads.first { $0.id == ids[2] })
        #expect(retrying.state == .queued)
        #expect(retrying.attempts == 1)
        #expect(try queue.uploadedAssetIDs(accountID: account) == ["asset-ok"])
        // The finished upload's files are gone.
        #expect(!FileManager.default.fileExists(atPath: transport.started[0].body.path(percentEncoded: false)))

        // Backoff: not again right away …
        await queue.process()
        #expect(transport.started.count == 3)
        // … but after the wait, with the body written the first time.
        clock.now = clock.now.addingTimeInterval(31)
        await queue.process()
        #expect(transport.started.count == 4)
        #expect(transport.started[3].id == ids[2])
        #expect(transport.started[3].body == transport.started[2].body)

        // A failed one goes again only when asked.
        await queue.retry(uploadID: ids[1])
        #expect(transport.started.last?.id == ids[1])
    }

    @Test func waitsOfflineAndKeepsEverything() async throws {
        let server = StubTransport() // no canned answer: behaves like an unreachable server
        server.failWith = URLError(.notConnectedToInternet)
        let transport = FakeTransport()
        let queue = try makeQueue(server: server, transport: transport, clock: TestClock())
        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: "Written on the mountain", placeName: nil, lat: nil, lon: nil,
            occurredAt: Date(), media: [try media("a")]
        )
        await queue.process()
        #expect(transport.started.isEmpty)
        #expect(try queue.snapshot(accountID: account, tripID: 1).localSteps.count == 1)
    }

    @Test func unreachableServerDoesNotHoldUpOtherAccounts() async throws {
        let down = StubTransport()
        down.failWith = URLError(.cannotConnectToHost)
        let up = StubTransport()
        up.responses["createStep"] = (201, "application/json", stepJSON)
        let other = UUID()
        let clock = TestClock()
        let queue = UploadQueue(
            database: try AppDatabase.inMemory(),
            directory: directory,
            transport: FakeTransport(),
            now: { clock.now },
            clientFor: { [account] id in
                ServerClient(baseURL: URL(string: "https://trips.example.com")!, token: "osa_t", transport: id == account ? down : up)
            }
        )
        for id in [account, other] {
            try await queue.enqueueStep(
                accountID: id, tripID: 1, body: "x", placeName: nil, lat: nil, lon: nil, occurredAt: Date(), media: []
            )
            clock.now += 1 // The unreachable account's step comes first.
        }
        await queue.process()
        #expect(up.requests.count == 1)
        #expect(try queue.snapshot(accountID: account, tripID: 1).localSteps.count == 1)
    }

    @Test func remembersWhyTheServerRefusedAStep() async throws {
        let server = StubTransport()
        server.responses["createStep"] = (
            404, "application/problem+json",
            #"{"type":"urn:ownsteps:problem:trip_not_found","title":"","status":404,"code":"trip_not_found"}"#
        )
        let queue = try makeQueue(server: server, transport: FakeTransport(), clock: TestClock())
        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: "x", placeName: nil, lat: nil, lon: nil, occurredAt: Date(), media: []
        )
        await queue.process()
        #expect(try queue.snapshot(accountID: account, tripID: 1).localSteps.first?.step.lastError == "trip_not_found")
    }

    @Test func findsFailedUploadsOfDeletedSteps() async throws {
        let transport = FakeTransport()
        let queue = try makeQueue(server: StubTransport(), transport: transport, clock: TestClock())
        try await queue.enqueueMedia(accountID: account, tripID: 1, stepID: 42, media: [try media("a")])
        await queue.process()
        // Still on its way: never dropped, whatever the trip says.
        var snapshot = try queue.snapshot(accountID: account, tripID: 1)
        #expect(snapshot.orphans(stepIDs: []).isEmpty)
        #expect(!snapshot.missesStep)

        let id = try #require(transport.started.first?.id)
        await queue.handleCompletion(uploadID: id, statusCode: 404, body: Data(#"{"code":"step_not_found"}"#.utf8), error: nil)
        snapshot = try queue.snapshot(accountID: account, tripID: 1)
        #expect(snapshot.missesStep)
        #expect(snapshot.orphans(stepIDs: [42]).isEmpty)
        #expect(snapshot.orphans(stepIDs: [7]).map(\.id) == [id])
    }

    @Test func publishesTextlessStepsOnlyWithTheirFirstPhoto() async throws {
        let queue = try makeQueue(server: StubTransport(), transport: FakeTransport(), clock: TestClock())
        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: "  ", placeName: " ", lat: nil, lon: nil,
            occurredAt: Date(), media: [try media("a")]
        )
        let step = try #require(try queue.snapshot(accountID: account, tripID: 1).localSteps.first?.step)
        #expect(step.publish == false)
        #expect(step.placeName == nil)
    }

    /// "bytes of clip" in parts of five: "bytes", " of c", "lip".
    @Test func goesOnWhereALargeUploadBrokeOff() async throws {
        let server = StubTransport()
        server.responses["getInfo"] = (200, "application/json", infoJSON.replacing("\"changes\"]", with: "\"upload-parts\"]"))
        func has(_ parts: String) {
            server.responses["getUploadStatus"] = (200, "application/json", #"{"partBytes":5,"parts":[\#(parts)],"done":false}"#)
        }
        let transport = FakeTransport()
        let clock = TestClock()
        let queue = try makeQueue(server: server, transport: transport, clock: clock, partsFrom: 5)
        has("")
        try await queue.enqueueMedia(accountID: account, tripID: 1, stepID: 42, media: [try media("clip", video: true)])
        await queue.process()

        let id = try #require(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42]?.first?.id)
        #expect(transport.started.map(\.id) == ["\(id)/0/0/3", "\(id)/1/0/3", "\(id)/2/0/3"])
        #expect(transport.started[1].request.url?.path() == "/api/v1/uploads/\(id)/1")
        #expect(transport.started[1].request.httpMethod == "PUT")
        #expect(try transport.started.map { try String(contentsOf: $0.body, encoding: .utf8) } == ["bytes", " of c", "lip"])

        // The last part running decides: the first got through …
        transport.active = ["\(id)/1/0/3"]
        await queue.handleCompletion(uploadID: "\(id)/0/0/3", statusCode: 204, body: nil, error: nil)
        #expect(transport.started.count == 3)
        await queue.reconcile()
        #expect(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42]?.first?.state == .uploading)
        // … the second didn't, so it waits.
        transport.active = []
        has("0,2")
        await queue.handleCompletion(uploadID: "\(id)/1/0/3", statusCode: nil, body: nil, error: URLError(.networkConnectionLost))
        let waiting = try #require(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42]?.first)
        #expect(waiting.state == .queued)
        #expect(waiting.attempts == 1)

        clock.now += 31
        await queue.process()
        #expect(transport.started.dropFirst(3).map(\.id) == ["\(id)/1/2/3"])
        #expect(try String(contentsOf: transport.started[3].body, encoding: .utf8) == " of c")

        // Everything there: the request that puts it together.
        has("0,1,2")
        await queue.handleCompletion(uploadID: "\(id)/1/2/3", statusCode: 204, body: nil, error: nil)
        let last = try #require(transport.started.last)
        #expect(last.id == id)
        #expect(last.request.url?.path() == "/api/v1/steps/42/media")
        let form = try String(contentsOf: last.body, encoding: .utf8)
        #expect(form.contains("name=\"uploadId\"\r\n\r\n\(id)"))
        #expect(form.contains("name=\"size\"\r\n\r\n13"))
        #expect(form.contains("name=\"poster\""))
        #expect(!form.contains("name=\"file\""))

        // The server lost them: sent again, not given up.
        await queue.handleCompletion(uploadID: id, statusCode: 409, body: Data(#"{"code":"upload_incomplete"}"#.utf8), error: nil)
        #expect(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42]?.first?.state == .queued)
        await queue.handleCompletion(uploadID: id, statusCode: 201, body: Data(#"{"photo":{"id":7}}"#.utf8), error: nil)
        #expect(try queue.hasPending(accountID: account) == false)
        #expect(try FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false)).isEmpty)
    }

    @Test func sendsALargeFileWholeToAnOlderServer() async throws {
        let server = StubTransport()
        server.responses["getInfo"] = (200, "application/json", infoJSON.replacing("\"changes\"]", with: "\"upload-parts\"]"))
        server.responses["getUploadStatus"] = (200, "application/json", #"{"partBytes":5,"parts":[],"done":false}"#)
        let transport = FakeTransport()
        let clock = TestClock()
        let queue = try makeQueue(server: server, transport: transport, clock: clock, partsFrom: 5)
        try await queue.enqueueMedia(accountID: account, tripID: 1, stepID: 42, media: [try media("clip", video: true)])
        await queue.process()
        await queue.handleCompletion(uploadID: transport.started[0].id, statusCode: 503, body: nil, error: nil)

        // Back on an older version: the parts are one file again.
        server.responses["getInfo"] = (200, "application/json", infoJSON)
        clock.now += 31
        await queue.process()
        #expect(transport.started.count == 4)
        let body = try String(contentsOf: transport.started[3].body, encoding: .utf8)
        #expect(body.contains("\r\n\r\nbytes of clip\r\n"))
    }

    @Test func morePhotosForAStepShareABatch() async throws {
        let transport = FakeTransport()
        let clock = TestClock()
        let queue = try makeQueue(server: StubTransport(), transport: transport, clock: clock)
        try await queue.enqueueMedia(accountID: account, tripID: 1, stepID: 42, media: [try media("a"), try media("b")])
        let uploads = try #require(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42])
        #expect(uploads.map(\.sortIndex) == [0, 1])
        #expect(Set(uploads.map(\.batch)).count == 1)
    }

    @Test func splitsWithAnotherSizeAndAfterAnInterruption() async throws {
        let files = QueueFiles(directory: directory)
        let upload = try files.adopt(
            media("clip"), accountID: account, tripID: 1, index: 0, stepClientUUID: nil, now: Date()
        )
        func parts(_ size: Int) throws -> [String] {
            try (0..<files.split(upload, partBytes: size)).map {
                try String(contentsOf: files.partURL(upload, $0, partBytes: size), encoding: .utf8)
            }
        }
        #expect(try parts(5) == ["bytes", " of c", "lip"])
        #expect(try parts(5) == ["bytes", " of c", "lip"])
        #expect(try parts(4) == ["byte", "s of", " cli", "p"])
        // Stopped after the last two parts: the rest is still in the file.
        for part in [0, 1] { try FileManager.default.removeItem(at: files.partURL(upload, part, partBytes: 4)) }
        try Data("bytes of".utf8).write(to: files.url(upload.fileName))
        #expect(try parts(4) == ["byte", "s of", " cli", "p"])
        #expect(try parts(13) == ["bytes of clip"])
    }

    @Test func addsUpTheProgressOfParts() {
        var progress = PartProgress()
        let first = UploadPartID(uploadID: "a", part: 1, stored: 2, count: 4)
        #expect(UploadPartID(first.description) == first)
        #expect(UploadPartID("a") == nil)
        #expect(progress.report(first, 0.5) == 0.625)
        #expect(progress.report(UploadPartID(uploadID: "a", part: 3, stored: 2, count: 4), 0.5) == 0.75)
        #expect(progress.report(UploadPartID(uploadID: "a", part: 3, stored: 3, count: 4), 0) == 0.75)
    }

    @Test func requeuesUploadsTheSystemForgot() async throws {
        let server = StubTransport()
        server.responses["createStep"] = (201, "application/json", stepJSON)
        let transport = FakeTransport()
        let queue = try makeQueue(server: server, transport: transport, clock: TestClock())
        try await queue.enqueueStep(
            accountID: account, tripID: 1, body: "x", placeName: nil, lat: nil, lon: nil,
            occurredAt: Date(), media: [try media("a"), try media("b")]
        )
        await queue.process()
        transport.active = [transport.started[0].id]

        await queue.reconcile()
        let states = try #require(try queue.snapshot(accountID: account, tripID: 1).uploadsByStepID[42]).map(\.state)
        #expect(states == [.uploading, .queued])
    }
}

@Suite struct PreviewAndDateTests {
    @Test func makesUprightThumbnails() throws {
        // Stored 64×48 with orientation 6 (rotated): the preview is portrait.
        let thumb = try #require(MediaPreparation.thumbnail(fromImage: try makeHEIC(gps: nil), maxPixels: 32))
        let props = properties(of: thumb)
        #expect(props[kCGImagePropertyPixelWidth] as? Int == 24)
        #expect(props[kCGImagePropertyPixelHeight] as? Int == 32)
    }

    @Test func readsTheCaptureTimeInTheServerZone() throws {
        let date = try #require(MediaPreparation.captureDate(
            in: try makeHEIC(gps: nil), timeZone: TimeZone(identifier: "Europe/Oslo")!
        ))
        // 18:30 in Oslo in July is 16:30 UTC.
        #expect(ISO8601DateFormatter().string(from: date) == "2027-07-03T16:30:00Z")
    }
}

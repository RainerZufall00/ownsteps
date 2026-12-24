import Foundation
import OwnStepsAPI

/// Everything an author changes. Optional fields left `nil` keep their value
/// on the server; an empty string clears a text or date field.
extension ServerClient {
    // MARK: Account

    /// The name the author shows under their comments, the old ones included.
    public func rename(to name: String) async throws -> Components.Schemas.User {
        switch try await client.updateMe(body: .json(.init(name: name))) {
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    // MARK: Trips

    public func createTrip(
        title: String,
        summary: String?,
        startDate: String?,
        endDate: String?
    ) async throws -> Components.Schemas.Trip {
        let output = try await client.createTrip(
            body: .json(.init(title: title, summary: summary, startDate: startDate, endDate: endDate))
        )
        switch output {
        case .created(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    public func updateTrip(
        id: Int,
        _ patch: Components.Schemas.TripPatch
    ) async throws -> Components.Schemas.Trip {
        let output = try await client.updateTrip(path: .init(tripId: String(id)), body: .json(patch))
        switch output {
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    /// Deletes the trip with all its steps, photos and comments, for good.
    /// The caller has the author confirm it first.
    public func deleteTrip(id: Int) async throws {
        switch try await client.deleteTrip(path: .init(tripId: String(id))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    /// Uploads a prepared JPEG as the trip's cover and returns the photo's
    /// ID. Directly, not through the queue: it's one image and the form waits.
    public func uploadCover(tripID: Int, jpeg: URL, session: URLSession = .shared) async throws -> Int {
        let multipart = MultipartBody()
        let bodyFile = MediaPreparation.temporaryFile("body")
        defer { try? FileManager.default.removeItem(at: bodyFile) }
        try multipart.write([.file(name: "file", fileName: "cover.jpg", mime: "image/jpeg", url: jpeg)], to: bodyFile)
        let (data, response) = try await session.upload(
            for: uploadRequest(path: "api/v1/trips/\(tripID)/cover", contentType: multipart.contentType),
            fromFile: bodyFile
        )
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw APIError.from(responseBody: data, status: status) }
        guard let photo = try? JSONDecoder().decode(CreatedPhoto.self, from: data) else {
            throw APIError.unexpected(status: status)
        }
        return photo.id
    }

    // MARK: Steps

    /// Idempotent through `clientUUID`: a retry returns the step created the
    /// first time ([D19]).
    public func createStep(
        tripID: Int,
        clientUUID: String,
        body: String,
        placeName: String?,
        lat: Double?,
        lon: Double?,
        occurredAt: Date,
        publish: Bool,
        legs: [Components.Schemas.TravelLeg]? = nil
    ) async throws -> Components.Schemas.Step {
        let output = try await client.createStep(
            path: .init(tripId: String(tripID)),
            body: .json(.init(
                clientUuid: clientUUID,
                body: body,
                placeName: placeName,
                lat: lat,
                lon: lon,
                occurredAt: occurredAt,
                publish: publish,
                legs: legs
            ))
        )
        switch output {
        case .created(let response): return try response.body.json
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    public func updateStep(id: Int, _ patch: Components.Schemas.StepPatch) async throws -> Components.Schemas.Step {
        let output = try await client.updateStep(path: .init(stepId: String(id)), body: .json(patch))
        switch output {
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    public func deleteStep(id: Int) async throws {
        switch try await client.deleteStep(path: .init(stepId: String(id))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    /// The upload request for one photo or video (multipart, see `UploadQueue`).
    public func mediaUploadRequest(stepID: Int, contentType: String) -> URLRequest {
        uploadRequest(path: "api/v1/steps/\(stepID)/media", contentType: contentType)
    }

    /// What the server has of a file sent in parts, or `nil` from one before
    /// 1.2 – that wants it whole.
    func uploadStatus(uploadID: String) async throws -> Components.Schemas.UploadStatus? {
        guard case .ok(let info) = try await client.getInfo() else { throw APIError.notOwnSteps }
        guard try info.body.json.features.contains("upload-parts") else { return nil }
        switch try await client.getUploadStatus(path: .init(uploadId: uploadID)) {
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    func partUploadRequest(uploadID: String, part: Int) -> URLRequest {
        var request = uploadRequest(path: "api/v1/uploads/\(uploadID)/\(part)", contentType: "application/octet-stream")
        request.httpMethod = "PUT"
        return request
    }

    // MARK: Photos

    /// The first photo is the step's preview. Servers before 1.2 can't.
    public func sortPhotos(stepID: Int, _ photoIDs: [Int]) async throws {
        switch try await client.sortPhotos(path: .init(stepId: String(stepID)), body: .json(.init(photoIds: photoIDs))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    /// `nil` or an empty caption removes it.
    public func updateCaption(photoID: Int, caption: String?) async throws -> Components.Schemas.Photo {
        let output = try await client.updatePhoto(
            path: .init(photoId: String(photoID)),
            body: .json(.init(caption: caption ?? ""))
        )
        switch output {
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    public func deletePhoto(id: Int) async throws {
        switch try await client.deletePhoto(path: .init(photoId: String(id))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    // MARK: Helpers

    func uploadRequest(path: String, contentType: String) -> URLRequest {
        var request = authorized(URLRequest(url: baseURL.appending(path: path)))
        request.httpMethod = "POST"
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }
}

/// What an upload answers that the queue and the cover need: the photo's ID.
/// (Media uploads wrap it as `{ photo, step }`.)
struct CreatedPhoto: Decodable {
    let id: Int
}

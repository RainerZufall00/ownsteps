import Foundation
import OpenAPIRuntime
import OwnStepsAPI

/// The real way on the map ([E22]).
extension ServerClient {
    /// The way between a trip's steps, or `nil` if this server can't tell
    /// it – then the map joins the steps with straight lines. Only throws
    /// when the server can't be reached, so an offline copy isn't given up.
    public func route(tripID: Int) async throws -> Components.Schemas.Route? {
        do {
            guard case .ok(let response) = try await client.getRoute(path: .init(tripId: String(tripID))) else { return nil }
            return try response.body.json
        } catch {
            let cause = APIError.underlying(error)
            if cause is URLError || cause is CancellationError { throw cause }
            // Servers before 0.8 answer with a web page.
            return nil
        }
    }

    /// Imports a GPX file; `trimEnds` cuts off its first and last 500 m.
    /// Directly, not through the queue: the settings wait for the result.
    public func uploadTrack(tripID: Int, gpx: URL, trimEnds: Bool, session: URLSession = .shared) async throws {
        let multipart = MultipartBody()
        let bodyFile = MediaPreparation.temporaryFile("body")
        defer { try? FileManager.default.removeItem(at: bodyFile) }
        // The name comes from outside and stands quoted in a header.
        let name = gpx.lastPathComponent.filter { $0 != "\"" && !$0.isNewline }
        try multipart.write([
            .field(name: "trimEnds", value: trimEnds ? "true" : "false"),
            .file(name: "file", fileName: name, mime: "application/gpx+xml", url: gpx),
        ], to: bodyFile)
        let (data, response) = try await session.upload(
            for: uploadRequest(path: "api/v1/trips/\(tripID)/tracks", contentType: multipart.contentType),
            fromFile: bodyFile
        )
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw APIError.from(responseBody: data, status: status) }
    }

    public func deleteTrack(id: Int) async throws {
        switch try await client.deleteTrack(path: .init(trackId: String(id))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }

    /// How the travellers got to a step from the one before; `nil` = not said.
    public func setTravelMode(stepID: Int, _ mode: Components.Schemas.TravelMode?) async throws {
        switch try await client.setLeg(path: .init(stepId: String(stepID)), body: .json(.init(mode: mode))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }
}

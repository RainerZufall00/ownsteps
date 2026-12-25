import Foundation
import OwnStepsAPI

extension ServerClient {
    /// The trip in numbers ([E26]); servers before 1.2 don't have it.
    public func recap(tripID: Int) async throws -> Components.Schemas.Recap {
        switch try await client.getRecap(path: .init(tripId: String(tripID))) {
        case .ok(let response): return try response.body.json
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }
}

extension Components.Schemas.Recap {
    /// Whether anybody said how the travellers got around.
    public var showsModes: Bool { distance.byMode.contains { $0.by != "unknown" } }

    /// "NO" → 🇳🇴
    public static func flag(of country: String) -> String {
        String(String.UnicodeScalarView(country.unicodeScalars.compactMap { UnicodeScalar(0x1F1A5 + $0.value) }))
    }
}

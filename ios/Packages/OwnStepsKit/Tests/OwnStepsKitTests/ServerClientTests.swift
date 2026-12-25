import Foundation
import HTTPTypes
import OpenAPIRuntime
import Testing
@testable import OwnStepsKit

/// Answers requests with canned responses and remembers what it was asked.
final class StubTransport: ClientTransport, @unchecked Sendable {
    var responses: [String: (status: Int, contentType: String, body: String)] = [:]
    private(set) var requests: [HTTPRequest] = []
    /// The last body per operation.
    private(set) var bodies: [String: String] = [:]
    /// Throw instead of answering, like an unreachable server.
    var failWith: (any Error)?

    func send(
        _ request: HTTPRequest,
        body: HTTPBody?,
        baseURL: URL,
        operationID: String
    ) async throws -> (HTTPResponse, HTTPBody?) {
        requests.append(request)
        if let body { bodies[operationID] = try await String(collecting: body, upTo: 1 << 20) }
        if let failWith { throw failWith }
        guard let canned = responses[operationID] else {
            return (HTTPResponse(status: .notFound), HTTPBody("<html>404</html>"))
        }
        var response = HTTPResponse(status: .init(code: canned.status))
        response.headerFields[.contentType] = canned.contentType
        return (response, HTTPBody(canned.body))
    }
}

let infoJSON = """
{"name":"OwnSteps","version":"0.1.0","apiVersion":1,"minAppVersion":"1.0.0",
 "setupComplete":true,"timeZone":"Europe/Berlin","auth":{"password":true,"oidc":true,"oidcLabel":"Pocket ID"},
 "features":["viewers","changes"]}
"""

let routeJSON = """
{"enabled":true,"creditRouting":true,
 "lines":[{"style":"solid","points":[[11.58,48.14],[13.4,52.52]]},{"style":"dashed","points":[[13.4,52.52],[2.35,48.86]]}],
 "tracks":[{"id":1,"tripId":3,"name":"a.gpx","startedAt":"2026-07-02T08:30:00.000Z","endedAt":null}],
 "legs":[{"stepId":5,"legs":[{"mode":"car","to":{"name":"Airport","lat":48.35,"lon":11.79}},{"mode":"flight"}]}]}
"""

/// "party" is a reaction only a newer server knows.
let reactionsJSON = """
{"enabled":true,"steps":[{"stepId":5,"mine":"heart",
 "counts":[{"reaction":"heart","count":2},{"reaction":"party","count":1}],
 "people":[{"reaction":"heart","name":"Grandma"},{"reaction":"heart"}]}]}
"""

@Suite struct ServerClientTests {
    let base = URL(string: "https://trips.example.com")!

    @Test func readsServerInfo() async throws {
        let transport = StubTransport()
        transport.responses["getInfo"] = (200, "application/json", infoJSON)
        let info = try await ServerClient(baseURL: base, transport: transport)
            .info(appVersion: "1.0.0")
        #expect(info.auth.oidcLabel == "Pocket ID")
        #expect(transport.requests.first?.path == "/api/v1/info")
    }

    @Test func refusesTooOldApps() async {
        let transport = StubTransport()
        transport.responses["getInfo"] = (
            200, "application/json",
            infoJSON.replacingOccurrences(of: "\"minAppVersion\":\"1.0.0\"", with: "\"minAppVersion\":\"2.0.0\"")
        )
        await #expect(throws: APIError.incompatible(serverVersion: "0.1.0")) {
            try await ServerClient(baseURL: base, transport: transport).info(appVersion: "1.0.0")
        }
    }

    @Test func recognizesForeignServers() async {
        let transport = StubTransport()
        await #expect(throws: APIError.notOwnSteps) {
            try await ServerClient(baseURL: base, transport: transport).info(appVersion: "1.0.0")
        }
    }

    @Test func mapsProblemDocuments() async {
        let transport = StubTransport()
        transport.responses["createToken"] = (
            401, "application/problem+json",
            #"{"type":"urn:ownsteps:problem:credentials_invalid","title":"x","status":401,"code":"credentials_invalid"}"#
        )
        await #expect(throws: APIError.problem(code: "credentials_invalid", status: 401)) {
            try await ServerClient(baseURL: base, transport: transport)
                .signIn(email: "a@b.c", password: "x", deviceName: "iPhone")
        }
    }

    @Test func sendsTheTokenAndParsesDates() async throws {
        let transport = StubTransport()
        transport.responses["listTrips"] = (
            200, "application/json",
            #"{"items":[{"id":1,"title":"Norway","summary":null,"startDate":"2026-07-01","endDate":null,"coverPhotoId":null,"stepCount":2,"photoCount":3,"firstStepAt":"2026-07-02T08:30:00.000Z","lastStepAt":null,"updatedAt":"2026-07-03T10:00:00.000Z"}],"nextCursor":null}"#
        )
        let trips = try await ServerClient(baseURL: base, token: "osa_secret", transport: transport).trips()
        #expect(trips.first?.title == "Norway")
        #expect(trips.first?.firstStepAt == ISO8601DateFormatter().date(from: "2026-07-02T08:30:00Z"))
        #expect(transport.requests.first?.headerFields[.authorization] == "Bearer osa_secret")
    }

    @Test func readsTheWayBetweenTheSteps() async throws {
        let transport = StubTransport()
        transport.responses["getRoute"] = (200, "application/json", routeJSON)
        let route = try #require(try await ServerClient(baseURL: base, transport: transport).route(tripID: 3))
        #expect(transport.requests.first?.path == "/api/v1/trips/3/route")
        #expect(route.lines.map(\.style) == [.solid, .dashed])
        #expect(route.lines[0].points == [[11.58, 48.14], [13.4, 52.52]])
        #expect(route.legs?.first?.legs.map(\.mode) == [.car, .flight])
        #expect(route.legs?.first?.legs.first?.to?.name == "Airport")
        #expect(route.tracks?.first?.name == "a.gpx")
    }

    @Test func managesWithoutTheWay() async throws {
        // Servers before 0.8 answer with a web page.
        let old = StubTransport()
        #expect(try await ServerClient(baseURL: base, transport: old).route(tripID: 3) == nil)

        // Offline is different: the copy on the device is still good.
        let offline = StubTransport()
        offline.failWith = URLError(.notConnectedToInternet)
        await #expect(throws: URLError.self) {
            try await ServerClient(baseURL: base, transport: offline).route(tripID: 3)
        }
    }

    @Test func saysHowTheTravellersGotThere() async throws {
        let transport = StubTransport()
        transport.responses["setLegs"] = (204, "application/json", "")
        let client = ServerClient(baseURL: base, transport: transport)
        try await client.setLegs(stepID: 5, [.init(mode: .car, to: .init(name: "Kiel", lat: 54.32, lon: 10.13)), .init(mode: .ship)])
        #expect(transport.requests.first?.path == "/api/v1/steps/5/legs")
        #expect(transport.bodies["setLegs"]?.contains("Kiel") == true)
        #expect(transport.bodies["setLegs"]?.contains("\"ship\"") == true)
        // Empty means "not said".
        try await client.setLegs(stepID: 5, [])
        #expect(transport.bodies["setLegs"]?.contains("mode") == false)
    }

    @Test func readsReactions() async throws {
        let transport = StubTransport()
        transport.responses["getReactions"] = (200, "application/json", reactionsJSON)
        let client = ServerClient(baseURL: base, transport: transport)
        let reactions = try #require(try await client.reactions(tripID: 3))
        #expect(transport.requests.first?.path == "/api/v1/trips/3/reactions")
        let step = try #require(reactions.of(stepID: 5))
        #expect(step.own == .heart)
        #expect(step.count(.heart) == 2)
        #expect(step.people?.map(\.name) == ["Grandma", nil])
        // Nobody reacted yet.
        #expect(reactions.of(stepID: 6)?.count(.wow) == 0)

        // Servers before 1.2 answer with a web page.
        #expect(try await ServerClient(baseURL: base, transport: StubTransport()).reactions(tripID: 3) == nil)
    }

    @Test func readsTheRecap() async throws {
        let transport = StubTransport()
        transport.responses["getRecap"] = (200, "application/json", """
        {"days":19,"countries":["DE","NO"],"places":6,"photos":80,"videos":2,
         "distance":{"meters":2749646,"estimated":true,"byMode":[{"by":"flight","meters":2547757},{"by":"unknown","meters":201889}]},
         "farthest":{"stepId":4,"meters":2424986},"longestLeg":{"fromStepId":3,"stepId":4,"meters":1148378}}
        """)
        let recap = try await ServerClient(baseURL: base, transport: transport).recap(tripID: 3)
        #expect(transport.requests.first?.path == "/api/v1/trips/3/recap")
        #expect(recap.days == 19)
        #expect(recap.showsModes)
        #expect(recap.longestLeg?.fromStepId == 3)
        #expect(recap.favourite == nil)
        #expect(Components.Schemas.Recap.flag(of: "NO") == "🇳🇴")
    }

    @Test func showsAnOwnReactionBeforeTheServerAnswers() throws {
        let before = try JSONDecoder().decode(Components.Schemas.TripReactions.self, from: Data(reactionsJSON.utf8))
        let replaced = try #require(before.with(stepID: 5, own: .wow).of(stepID: 5))
        #expect(replaced.count(.heart) == 1)
        #expect(replaced.count(.wow) == 1)
        #expect(replaced.own == .wow)
        #expect(before.with(stepID: 5, own: nil).of(stepID: 5)?.count(.heart) == 1)
        #expect(before.with(stepID: 6, own: .laugh).of(stepID: 6)?.count(.laugh) == 1)
        #expect(Components.Schemas.TripReactions(enabled: false, steps: []).of(stepID: 5) == nil)
    }

    @Test func reactsAndTakesItBack() async throws {
        let transport = StubTransport()
        transport.responses["react"] = (204, "application/json", "")
        transport.responses["removeReaction"] = (204, "application/json", "")
        let client = ServerClient(baseURL: base, transport: transport)
        try await client.react(stepID: 5, .thumbsUp)
        try await client.react(stepID: 5, nil)
        #expect(transport.requests.map(\.path) == ["/api/v1/steps/5/reaction", "/api/v1/steps/5/reaction"])
        #expect(transport.requests.map(\.method) == [.put, .delete])
        #expect(transport.bodies["react"]?.contains("thumbs_up") == true)
    }

    @Test func sortsPhotos() async throws {
        let transport = StubTransport()
        transport.responses["sortPhotos"] = (204, "application/json", "")
        try await ServerClient(baseURL: base, transport: transport).sortPhotos(stepID: 5, [9, 7])
        #expect(transport.requests.first?.path == "/api/v1/steps/5/photo-order")
        let body = try #require(transport.bodies["sortPhotos"]).filter { !$0.isWhitespace }
        #expect(body == #"{"photoIds":[9,7]}"#)
    }

    @Test func buildsTheOIDCStartURL() throws {
        let pkce = PKCE(verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
        let url = ServerClient(baseURL: URL(string: "https://example.com/ownsteps")!)
            .oidcStartURL(pkce: pkce, state: "s1", deviceName: "Matthias’ iPhone")
        let components = try #require(URLComponents(url: url, resolvingAgainstBaseURL: false))
        #expect(components.path == "/ownsteps/api/v1/auth/oidc/start")
        #expect(components.queryItems?.first { $0.name == "code_challenge" }?.value == pkce.challenge)
    }
}

@Suite struct TokenStoreTests {
    @Test func storesAndRemovesTokens() throws {
        let store = InMemoryTokenStore()
        let id = UUID()
        try store.setToken("osa_1", for: id)
        #expect(try store.token(for: id) == "osa_1")
        try store.removeToken(for: id)
        #expect(try store.token(for: id) == nil)
    }
}

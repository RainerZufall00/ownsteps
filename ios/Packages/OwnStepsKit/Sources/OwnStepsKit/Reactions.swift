import Foundation
import OpenAPIRuntime
import OwnStepsAPI

/// What a step can be reacted to with, in the order shown ([E23]). The
/// server's answers carry plain strings; a kind this app doesn't know yet
/// isn't shown.
public enum Reaction: String, CaseIterable, Sendable {
    case heart
    case thumbsUp = "thumbs_up"
    case laugh
    case wow

    public var emoji: String {
        switch self {
        case .heart: "❤️"
        case .thumbsUp: "👍"
        case .laugh: "😂"
        case .wow: "😮"
        }
    }
}

extension Components.Schemas.StepReactions {
    public func count(_ reaction: Reaction) -> Int {
        counts.first { $0.reaction == reaction.rawValue }?.count ?? 0
    }

    /// This account's or reader's own.
    public var own: Reaction? { mine.flatMap(Reaction.init(rawValue:)) }
}

extension Components.Schemas.TripReactions {
    /// The reactions to a step, or `nil` while they're switched off.
    public func of(stepID: Int) -> Components.Schemas.StepReactions? {
        guard enabled else { return nil }
        return steps.first { $0.stepId == stepID } ?? .init(stepId: stepID, counts: [])
    }

    /// With one's own reaction to a step changed, until the server's
    /// numbers arrive.
    public func with(stepID: Int, own: Reaction?) -> Self {
        guard var step = of(stepID: stepID) else { return self }
        let before = step.own
        step.counts = Reaction.allCases.compactMap { reaction -> Components.Schemas.ReactionCount? in
            let count = step.count(reaction) + (reaction == own ? 1 : 0) - (reaction == before ? 1 : 0)
            return count > 0 ? Components.Schemas.ReactionCount(reaction: reaction.rawValue, count: count) : nil
        }
        step.mine = own?.rawValue
        var changed = self
        changed.steps.removeAll { $0.stepId == stepID }
        changed.steps.append(step)
        return changed
    }
}

extension ServerClient {
    /// The reactions to a trip's steps, or `nil` if this server doesn't know
    /// them. Only throws when it can't be reached, like `route(tripID:)`.
    public func reactions(tripID: Int) async throws -> Components.Schemas.TripReactions? {
        do {
            guard case .ok(let response) = try await client.getReactions(path: .init(tripId: String(tripID))) else { return nil }
            return try response.body.json
        } catch {
            let cause = APIError.underlying(error)
            if cause is URLError || cause is CancellationError { throw cause }
            // Servers before 1.2 answer with a web page.
            return nil
        }
    }

    /// Sets one's own reaction to a step, or takes it back.
    public func react(stepID: Int, _ reaction: Reaction?) async throws {
        guard let kind = reaction.flatMap({ Components.Schemas.ReactionSet.ReactionPayload(rawValue: $0.rawValue) }) else {
            switch try await client.removeReaction(path: .init(stepId: String(stepID))) {
            case .noContent: return
            case .default(let status, let response): throw problem(response.body, status: status)
            }
        }
        switch try await client.react(path: .init(stepId: String(stepID)), body: .json(.init(reaction: kind))) {
        case .noContent: return
        case .default(let status, let response): throw problem(response.body, status: status)
        }
    }
}

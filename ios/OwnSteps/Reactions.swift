import OwnStepsKit
import SwiftUI

extension Reaction {
    var label: Text {
        switch self {
        case .heart: Text("Heart")
        case .thumbsUp: Text("Thumbs up")
        case .laugh: Text("Laughing")
        case .wow: Text("Amazed")
        }
    }
}

/// The four reactions to a step, one tap each, over a story's picture ([E23]).
struct ReactionBar: View {
    let reactions: Components.Schemas.StepReactions
    let react: (Reaction) -> Void

    var body: some View {
        HStack(spacing: 8) {
            ForEach(Reaction.allCases, id: \.self) { reaction in
                let count = reactions.count(reaction)
                let isOwn = reactions.own == reaction
                Button { react(reaction) } label: {
                    HStack(spacing: 6) {
                        Text(reaction.emoji)
                        if count > 0 {
                            Text("\(count)")
                                .font(.subheadline.weight(.semibold))
                                .monospacedDigit()
                        }
                    }
                    .padding(.horizontal, 12)
                    .frame(minWidth: 46, minHeight: 38)
                    .background(.white.opacity(isOwn ? 0.35 : 0.15), in: .capsule)
                    .overlay { Capsule().strokeBorder(.white.opacity(isOwn ? 1 : 0.2)) }
                    .contentShape(.capsule)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(reaction.label)
                .accessibilityValue(Text("\(count)"))
                .accessibilityAddTraits(isOwn ? .isSelected : [])
            }
        }
        .lineLimit(1)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .sensoryFeedback(.selection, trigger: reactions.mine)
    }
}

/// Who reacted – the server only tells authors.
struct ReactionPeople: View {
    let people: [Components.Schemas.ReactionPerson]

    private var groups: [String] {
        Reaction.allCases.compactMap { reaction in
            let some = people.filter { $0.reaction == reaction.rawValue }
            var names = some.compactMap(\.name)
            let visitors = some.count - names.count
            if visitors > 0 { names.append(String(localized: "\(visitors) visitors")) }
            return names.isEmpty ? nil : "\(reaction.emoji) \(names.joined(separator: ", "))"
        }
    }

    var body: some View {
        Text(groups.joined(separator: "   "))
            .font(.footnote)
            .foregroundStyle(.secondary)
            .lineLimit(3)
    }
}

/// The trip's switch for reactions. Shows nothing while `reactions` is
/// missing – with a server that doesn't know them yet, for good.
struct ReactionSettings: View {
    let account: Account
    let tripID: Int
    @Binding var reactions: Components.Schemas.TripReactions?
    let onChange: () -> Void

    @Environment(AppModel.self) private var model
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        if let reactions {
            Section {
                Toggle("Allow reactions", isOn: Binding(get: { reactions.enabled }, set: { setEnabled($0) }))
                    .disabled(busy)
            } header: {
                Text("Reactions")
            } footer: {
                if let error {
                    Text(error).foregroundStyle(.red)
                } else {
                    Text("Everyone who sees the trip can react to a step with one tap, also through the share link. Switching it off only hides the reactions.")
                }
            }
        }
    }

    private func setEnabled(_ enabled: Bool) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            let client = model.client(for: account)
            do {
                _ = try await client.updateTrip(id: tripID, .init(showReactions: enabled))
            } catch {
                self.error = ErrorText.message(for: error)
            }
            if let fresh = try? await client.reactions(tripID: tripID) { reactions = fresh }
            onChange()
        }
    }
}

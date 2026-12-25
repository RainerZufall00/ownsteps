import OwnStepsKit
import SwiftUI

/// The trip in numbers ([E26]), like the recap on the web. Counted by the
/// server each time, so it needs a connection.
struct RecapView: View {
    let account: Account
    let trip: Components.Schemas.TripDetail

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var recap: Components.Schemas.Recap?
    @State private var error: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    cover
                    if let recap {
                        numbers(recap)
                    } else if let error {
                        Text(error).foregroundStyle(.red).padding()
                    } else {
                        ProgressView().padding(40)
                    }
                }
                .frame(maxWidth: 640)
                .padding(16)
                .frame(maxWidth: .infinity)
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle("Recap")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button(role: .close) { dismiss() }
                }
            }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private func load() async {
        do {
            recap = try await model.client(for: account).recap(tripID: trip.id)
            error = nil
        } catch is CancellationError {
        } catch {
            self.error = ErrorText.message(for: error)
        }
    }

    private var cover: some View {
        Color.clear
            .frame(height: 260)
            .overlay { TripCover(account: account, trip: trip.withoutSteps) }
            .overlay {
                LinearGradient(colors: [.black.opacity(0.15), .black.opacity(0.75)], startPoint: .top, endPoint: .bottom)
            }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(trip.title).font(.title2.bold())
                    TripMetaLine(trip: trip.withoutSteps, calendar: model.calendar(for: account))
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.white.opacity(0.85))
                    if let recap, recap.distance.meters > 0 {
                        Text(Self.distance(recap.distance.meters))
                            .font(.system(.largeTitle, weight: .heavy))
                            .padding(.top, 8)
                    }
                }
                .foregroundStyle(.white)
                .padding(18)
            }
            .clipShape(.rect(cornerRadius: 26))
    }

    @ViewBuilder private func numbers(_ recap: Components.Schemas.Recap) -> some View {
        if recap.distance.estimated {
            Text("Where the exact way isn't known, the straight line counts.")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 8)
        }
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 130), spacing: 12)], spacing: 12) {
            if let days = recap.days { tile("\(days) days") }
            if !recap.countries.isEmpty { tile("\(recap.countries.count) countries") }
            if recap.places > 0 { tile("\(recap.places) places") }
            if recap.photos > 0 { tile("\(recap.photos) photos") }
            if recap.videos > 0 { tile("\(recap.videos) videos") }
        }
        if !recap.countries.isEmpty {
            card {
                ForEach(recap.countries, id: \.self) { code in
                    let name = Locale.current.localizedString(forRegionCode: code) ?? code
                    Text(verbatim: "\(Components.Schemas.Recap.flag(of: code)) \(name)")
                }
            }
        }
        if recap.showsModes { modes(recap.distance.byMode) }
        if let farthest = recap.farthest {
            card("Farthest from the start") {
                Text(name(of: farthest.stepId)).font(.headline)
                asTheCrowFlies(farthest.meters)
            }
        }
        if let leg = recap.longestLeg {
            card("Longest leap") {
                Text(verbatim: "\(name(of: leg.fromStepId)) → \(name(of: leg.stepId))").font(.headline)
                asTheCrowFlies(leg.meters)
            }
        }
        if let favourite = recap.favourite {
            card("Best-loved step") {
                Text(name(of: favourite.stepId)).font(.headline)
                Text("\(favourite.reactions) reactions").font(.subheadline).foregroundStyle(.secondary)
                if let photo = trip.steps.first(where: { $0.id == favourite.stepId })?.photos.first {
                    Color.clear
                        .frame(height: 200)
                        .overlay { RemoteImage(account: account, photo: photo, variant: .medium, fallbacks: [.thumb]) }
                        .clipShape(.rect(cornerRadius: 16))
                }
            }
        }
    }

    private func modes(_ entries: [Components.Schemas.RecapMode]) -> some View {
        card("Means of travel") {
            ForEach(entries, id: \.by) { entry in
                VStack(spacing: 6) {
                    HStack {
                        modeLabel(entry.by)
                        Spacer()
                        Text(Self.distance(entry.meters)).foregroundStyle(.secondary).monospacedDigit()
                    }
                    ProgressView(value: Double(entry.meters), total: Double(max(entries.first?.meters ?? 1, entry.meters, 1)))
                        .accessibilityHidden(true)
                }
            }
        }
    }

    @ViewBuilder private func modeLabel(_ by: String) -> some View {
        if let mode = Components.Schemas.TravelMode(rawValue: by) {
            Label(mode.name, systemImage: mode.symbol)
        } else if by == "track" {
            Label("Recorded track", systemImage: "point.topleft.down.to.point.bottomright.curvepath")
        } else {
            Text("Not said")
        }
    }

    private func tile(_ text: LocalizedStringKey) -> some View {
        Text(text)
            .font(.title3.bold())
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color(uiColor: .secondarySystemGroupedBackground), in: .rect(cornerRadius: 20))
    }

    private func card(_ title: LocalizedStringKey? = nil, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if let title {
                Text(title).font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
            }
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: .rect(cornerRadius: 20))
    }

    private func asTheCrowFlies(_ meters: Int) -> some View {
        Text("\(Self.distance(meters)) as the crow flies").font(.subheadline).foregroundStyle(.secondary)
    }

    private func name(of stepID: Int) -> String {
        guard let index = trip.steps.firstIndex(where: { $0.id == stepID }) else { return "" }
        return trip.steps[index].placeName ?? String(localized: "Step \(index + 1)")
    }

    /// "1,284 km"; below ten kilometers with one decimal.
    private static func distance(_ meters: Int) -> String {
        let kilometers = Double(meters) / 1000
        return Measurement(value: kilometers, unit: UnitLength.kilometers).formatted(
            .measurement(
                width: .abbreviated,
                usage: .asProvided,
                numberFormatStyle: FloatingPointFormatStyle<Double>().precision(.fractionLength(0...(kilometers < 10 ? 1 : 0)))
            )
        )
    }
}

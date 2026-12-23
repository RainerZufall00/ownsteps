import OwnStepsKit
import SwiftUI
import UniformTypeIdentifiers

/// The real way on the map ([E22]): the trip's switch and its GPX files.
/// Shows nothing while `route` is missing – with a server that doesn't know
/// it yet, for good.
struct RouteSettings: View {
    let account: Account
    let tripID: Int
    @Binding var route: Components.Schemas.Route?
    /// The way looks different now.
    let onChange: () -> Void

    @Environment(AppModel.self) private var model
    @State private var trimEnds = true
    @State private var importing = false
    @State private var busy = false
    /// What didn't work, one line per file.
    @State private var problems: [String] = []

    private var client: ServerClient { model.client(for: account) }

    var body: some View {
        Group {
            if let route {
                Section {
                    Toggle("Show the real way", isOn: Binding(get: { route.enabled }, set: { setEnabled($0) }))
                } header: {
                    Text("The way on the map")
                } footer: {
                    if route.enabled || problems.isEmpty {
                        Text("The map then follows your way instead of straight lines. Everyone who sees the trip sees it, also through the share link.")
                    } else {
                        problemText
                    }
                }
                if route.enabled {
                    Section {
                        ForEach(route.tracks ?? [], id: \.id) { track in
                            LabeledContent(track.name, value: day(of: track))
                        }
                        .onDelete { remove(at: $0) }
                        Toggle("Cut off both ends", isOn: $trimEnds)
                        Button { importing = true } label: {
                            HStack {
                                Label("Import GPX files", systemImage: "point.topleft.down.to.point.bottomright.curvepath")
                                if busy {
                                    Spacer()
                                    ProgressView()
                                }
                            }
                        }
                        // Any type: few apps give GPX files their own.
                        .fileImporter(isPresented: $importing, allowedContentTypes: [.data], allowsMultipleSelection: true) {
                            importFiles($0)
                        }
                    } footer: {
                        VStack(alignment: .leading, spacing: 8) {
                            if !problems.isEmpty { problemText }
                            Text("From a tracking app. Only the line is kept – no times and not the file itself. Cutting off both ends leaves out the first and last 500 m, so the map doesn't lead to your door. OwnSteps doesn't record anything.")
                            Text("Without a recording: edit a step and choose how you got there. For car, bike and on foot the server asks OpenStreetMap's routing service for the road, unless that's turned off.")
                        }
                    }
                }
            }
        }
        .disabled(busy)
    }

    private var problemText: some View {
        Text(problems.joined(separator: "\n")).foregroundStyle(.red)
    }

    private func day(of track: Components.Schemas.Track) -> String {
        guard let start = track.startedAt else { return String(localized: "without a date") }
        let timeZone = model.calendar(for: account).calendar.timeZone
        return start.formatted(Date.FormatStyle(timeZone: timeZone).day().month(.abbreviated).year())
    }

    private func setEnabled(_ enabled: Bool) {
        run { _ = try await client.updateTrip(id: tripID, .init(showRoute: enabled)) }
    }

    private func remove(at offsets: IndexSet) {
        let tracks = route?.tracks ?? []
        run {
            for index in offsets { try await client.deleteTrack(id: tracks[index].id) }
        }
    }

    private func importFiles(_ result: Result<[URL], any Error>) {
        run {
            // One after the other, so a broken file doesn't stop the rest.
            for file in try result.get() {
                let opened = file.startAccessingSecurityScopedResource()
                defer { if opened { file.stopAccessingSecurityScopedResource() } }
                do {
                    try await client.uploadTrack(tripID: tripID, gpx: file, trimEnds: trimEnds)
                } catch {
                    problems.append("\(file.lastPathComponent): \(ErrorText.message(for: error) ?? "")")
                }
            }
        }
    }

    private func run(_ action: @escaping () async throws -> Void) {
        busy = true
        problems = []
        Task {
            defer { busy = false }
            do {
                try await action()
            } catch {
                if let message = ErrorText.message(for: error) { problems.append(message) }
            }
            if let fresh = try? await client.route(tripID: tripID) { route = fresh }
            onChange()
        }
    }
}

/// How the travellers got to a step – only offered while the trip shows its
/// real way.
struct TravelModePicker: View {
    @Binding var mode: Components.Schemas.TravelMode?

    var body: some View {
        Section {
            Picker("How did you get here?", selection: $mode) {
                Text("Not said").tag(Components.Schemas.TravelMode?.none)
                ForEach(Components.Schemas.TravelMode.allCases, id: \.self) { mode in
                    Label(mode.name, systemImage: mode.symbol).tag(Optional(mode))
                }
            }
        } footer: {
            Text("From the step before – the map draws the way accordingly.")
        }
    }
}

extension Components.Schemas.TravelMode {
    var name: LocalizedStringKey {
        switch self {
        case .car: "Car"
        case .bike: "Bike"
        case .foot: "On foot"
        case .train: "Train"
        case .ship: "Ship"
        case .flight: "Plane"
        }
    }

    var symbol: String {
        switch self {
        case .car: "car"
        case .bike: "bicycle"
        case .foot: "figure.walk"
        case .train: "tram"
        case .ship: "ferry"
        case .flight: "airplane"
        }
    }
}

/// What the routing service asks for: a credit and a way to report wrong
/// roads.
struct RoutingCredit: View {
    var body: some View {
        HStack(spacing: 10) {
            Link(String("Routing: OSRM / FOSSGIS"), destination: URL(string: "https://routing.openstreetmap.de/about.html")!)
            Link("Fix the map", destination: URL(string: "https://www.openstreetmap.org/fixthemap")!)
        }
        .font(.caption2)
        .foregroundStyle(.primary)
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .glassEffect(.regular.interactive(), in: .capsule)
    }
}

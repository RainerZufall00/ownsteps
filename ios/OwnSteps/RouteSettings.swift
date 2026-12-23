import CoreLocation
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
/// real way. One means of travel, or several with the places where they
/// changed.
struct TravelLegsEditor: View {
    typealias Leg = Components.Schemas.TravelLeg

    /// Like the server's `MAX_LEGS`.
    private static let limit = 10

    /// Empty = not said.
    @Binding var legs: [Leg]
    /// Where the map opens.
    let near: CLLocationCoordinate2D?

    private var shown: [Leg] { legs.isEmpty ? [Leg()] : legs }

    var body: some View {
        Section {
            ForEach(Array(shown.enumerated()), id: \.offset) { index, leg in
                Picker(selection: mode(at: index)) {
                    Text("Not said").tag(Components.Schemas.TravelMode?.none)
                    ForEach(Components.Schemas.TravelMode.allCases, id: \.self) { mode in
                        Label(mode.name, systemImage: mode.symbol).tag(Optional(mode))
                    }
                } label: {
                    if index == 0 { Text("How did you get here?") } else { Text("Then by") }
                }
                if let stop = leg.to {
                    HStack {
                        StopButton(near: stop.coordinate) { place(at: index, $0) } label: {
                            LabeledContent("Change at", value: stop.title)
                        }
                        Button("Remove this change", systemImage: "minus.circle.fill", role: .destructive) { remove(at: index) }
                            .labelStyle(.iconOnly)
                            .foregroundStyle(.red)
                    }
                    // Otherwise a tap anywhere in the row presses both.
                    .buttonStyle(.borderless)
                }
            }
            if shown.count < Self.limit {
                StopButton(near: shown.dropLast().last?.to?.coordinate ?? near) { place(at: shown.count - 1, $0) } label: {
                    Label("Add a change", systemImage: "plus")
                }
            }
        } footer: {
            Text("From the step before – the map draws the way accordingly.")
        }
    }

    private func mode(at index: Int) -> Binding<Components.Schemas.TravelMode?> {
        // Asked once more for a row that was just removed.
        Binding(get: { shown.indices.contains(index) ? shown[index].mode : nil }, set: { mode in
            guard shown.indices.contains(index) else { return }
            var changed = shown
            changed[index].mode = mode
            set(changed)
        })
    }

    /// Sets where a leg ends. The last one ended at the step; now a new one does.
    private func place(at index: Int, _ stop: Components.Schemas.TravelStop) {
        guard shown.indices.contains(index) else { return }
        var changed = shown
        changed[index].to = stop
        if index == shown.count - 1 { changed.append(Leg()) }
        set(changed)
        guard stop.name.isEmpty else { return }
        Task {
            let location = CLLocation(latitude: stop.lat, longitude: stop.lon)
            guard let name = await CurrentLocation.placeName(for: location) else { return }
            for index in legs.indices where legs[index].to == stop { legs[index].to?.name = name }
        }
    }

    /// The leg then runs on to where the next one ended.
    private func remove(at index: Int) {
        guard shown.indices.contains(index + 1) else { return }
        var changed = shown
        changed[index].to = changed[index + 1].to
        changed.remove(at: index + 1)
        set(changed)
    }

    private func set(_ changed: [Leg]) {
        legs = changed == [Leg()] ? [] : changed
    }
}

/// Opens the map to pick where the travellers changed.
private struct StopButton<Label: View>: View {
    let near: CLLocationCoordinate2D?
    let pick: (Components.Schemas.TravelStop) -> Void
    @ViewBuilder let label: Label

    @State private var choosing = false

    var body: some View {
        Button { choosing = true } label: { label }
            .sheet(isPresented: $choosing) {
                LocationPickerView(initial: near) { coordinate, name in
                    pick(.init(name: name ?? "", lat: coordinate.latitude, lon: coordinate.longitude))
                }
            }
    }
}

private extension Components.Schemas.TravelStop {
    var coordinate: CLLocationCoordinate2D { .init(latitude: lat, longitude: lon) }
    var title: String { name.isEmpty ? String(format: "%.4f, %.4f", lat, lon) : name }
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

/// What the routing service asks for, in one small line: OpenStreetMap's
/// credit with the licence – Apple's map doesn't give it – and who made the
/// road. A tap offers the links, also the one to report mistakes.
struct RoutingCredit: View {
    var body: some View {
        Menu {
            Link("Fix the map", destination: URL(string: "https://www.openstreetmap.org/fixthemap")!)
            Link("© OpenStreetMap contributors", destination: URL(string: "https://www.openstreetmap.org/copyright")!)
            Link(String("ODbL"), destination: URL(string: "https://opendatacommons.org/licenses/odbl/")!)
            Link(String("Routing: OSRM / FOSSGIS"), destination: URL(string: "https://routing.openstreetmap.de/about.html")!)
        } label: {
            Text("© OpenStreetMap contributors (ODbL) · FOSSGIS")
                .font(.system(size: 9))
                .foregroundStyle(.white.opacity(0.85))
                .shadow(color: .black.opacity(0.7), radius: 2)
                .lineLimit(1)
                .contentShape(.rect)
        }
    }
}

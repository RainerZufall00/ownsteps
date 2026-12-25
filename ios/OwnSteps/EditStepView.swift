import CoreLocation
import OwnStepsKit
import SwiftUI

/// Changing a step the server has. Needs a connection – offline, only new
/// steps can be written ([D19]).
struct EditStepView: View {
    let account: Account
    let step: Components.Schemas.Step
    /// `nil` unless the trip shows its real way ([E22]).
    let route: Components.Schemas.Route?
    /// Servers before 1.2 keep the photos in the order they came.
    let canSortPhotos: Bool
    let onChange: () -> Void

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var bodyText: String
    @State private var placeName: String
    /// Typed by hand – then it stays until a newly picked place's name is known.
    @State private var placeTyped = false
    @State private var coordinate: CLLocationCoordinate2D?
    @State private var choosingOnMap = false
    @State private var date: Date
    @State private var captions: [Int: String]
    @State private var legs: [Components.Schemas.TravelLeg]
    /// The photos in their new order, without the removed ones.
    @State private var photos: [Components.Schemas.Photo]
    @State private var busy = false
    @State private var error: String?
    @State private var confirmDelete = false

    init(
        account: Account,
        step: Components.Schemas.Step,
        route: Components.Schemas.Route?,
        canSortPhotos: Bool,
        onChange: @escaping () -> Void
    ) {
        self.account = account
        self.step = step
        let shown = route?.enabled == true ? route : nil
        self.route = shown
        self.canSortPhotos = canSortPhotos
        self.onChange = onChange
        _photos = State(initialValue: step.photos)
        _legs = State(initialValue: Self.legs(to: step, in: shown))
        _bodyText = State(initialValue: step.body)
        _placeName = State(initialValue: step.placeName ?? "")
        _coordinate = State(initialValue: Self.coordinate(of: step))
        _date = State(initialValue: step.occurredAt)
        _captions = State(initialValue: Dictionary(uniqueKeysWithValues: step.photos.map { ($0.id, $0.caption ?? "") }))
    }

    private var calendar: TripCalendar { model.calendar(for: account) }

    private static func coordinate(of step: Components.Schemas.Step) -> CLLocationCoordinate2D? {
        guard let lat = step.lat, let lon = step.lon else { return nil }
        return CLLocationCoordinate2D(latitude: lat, longitude: lon)
    }

    private var moved: Bool {
        coordinate?.latitude != step.lat || coordinate?.longitude != step.lon
    }

    private static func legs(to step: Components.Schemas.Step, in route: Components.Schemas.Route?) -> [Components.Schemas.TravelLeg] {
        route?.legs?.first { $0.stepId == step.id }?.legs ?? []
    }

    private var legsChanged: Bool { legs != Self.legs(to: step, in: route) }

    private var hasChanges: Bool {
        bodyText != step.body
            || placeName != (step.placeName ?? "")
            || moved
            || date != step.occurredAt
            || legsChanged
            || photos.map(\.id) != step.photos.map(\.id)
            || step.photos.contains { (captions[$0.id] ?? "") != ($0.caption ?? "") }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("What happened?") {
                    TextField("Tell about this day …", text: $bodyText, axis: .vertical)
                        .lineLimit(4...12)
                }
                Section {
                    DatePicker("Date", selection: $date, displayedComponents: .date)
                        .environment(\.timeZone, calendar.calendar.timeZone)
                    TextField("Place (optional)", text: Binding(
                        get: { placeName },
                        set: { placeName = $0; placeTyped = !$0.isEmpty }
                    ))
                    Button { choosingOnMap = true } label: {
                        HStack {
                            Label("On the map", systemImage: "map")
                                .foregroundStyle(.primary)
                            Spacer()
                            if let coordinate {
                                Text(StepComposerView.coordinateText(coordinate))
                                    .font(.footnote.monospacedDigit())
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                    .sheet(isPresented: $choosingOnMap) {
                        LocationPickerView(initial: coordinate) { move(to: $0, name: $1) }
                    }
                }

                if route != nil { TravelLegsEditor(legs: $legs, near: coordinate) }

                if !photos.isEmpty {
                    Section {
                        ForEach(photos, id: \.id) { photo in
                            HStack(spacing: 12) {
                                RemoteImage(account: account, photo: photo, variant: .thumb)
                                    .frame(width: 56, height: 56)
                                    .clipShape(.rect(cornerRadius: 8))
                                TextField("Caption (optional)", text: Binding(
                                    get: { captions[photo.id] ?? "" },
                                    set: { captions[photo.id] = $0 }
                                ), axis: .vertical)
                            }
                        }
                        .onDelete { photos.remove(atOffsets: $0) }
                        .onMove(perform: canSortPhotos ? { photos.move(fromOffsets: $0, toOffset: $1) } : nil)
                    } header: {
                        Text("Photos")
                    } footer: {
                        if canSortPhotos, photos.count > 1 {
                            Text("Hold a photo and drag it to sort them. The first one is the preview.")
                        }
                    }
                }

                Section {
                    Button("Delete step", role: .destructive) { confirmDelete = true }
                }

                if let error {
                    Section { Text(error).foregroundStyle(.red) }
                }
            }
            .navigationTitle("Edit step")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    DiscardButton(hasChanges: hasChanges) { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(role: .confirm, action: save).disabled(busy)
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .interactiveDismissDisabled(hasChanges)
            .disabled(busy)
            .overlay { if busy { ProgressView().controlSize(.large) } }
            .confirmationDialog("Delete this step with all its photos?", isPresented: $confirmDelete, titleVisibility: .visible) {
                Button("Delete step", role: .destructive, action: delete)
            }
        }
    }

    /// Takes over a position picked on the map with its name ([E8]) – the old
    /// one belongs to the old place.
    private func move(to picked: CLLocationCoordinate2D, name: String?) {
        coordinate = picked
        if name != nil { placeTyped = false }
        if !placeTyped { placeName = name ?? "" }
        guard name == nil else { return }
        let before = placeName
        Task {
            let location = CLLocation(latitude: picked.latitude, longitude: picked.longitude)
            let found = await CurrentLocation.placeName(for: location)
            if placeName == before, coordinate?.latitude == picked.latitude, let found {
                placeName = found
                placeTyped = false
            }
        }
    }

    private func save() {
        run {
            let client = model.client(for: account)
            let dayChanged = !calendar.calendar.isDate(date, inSameDayAs: step.occurredAt)
            _ = try await client.updateStep(id: step.id, .init(
                body: bodyText,
                // An empty string clears the place.
                placeName: placeName.trimmingCharacters(in: .whitespaces),
                lat: moved ? coordinate?.latitude : nil,
                lon: moved ? coordinate?.longitude : nil,
                // The server keeps the time of day from the photos and only
                // swaps the date.
                occurredDate: dayChanged ? calendar.calendarDay(of: date) : nil
            ))
            if legsChanged { try await client.setLegs(stepID: step.id, legs) }
            let kept = photos.map(\.id)
            for photo in step.photos where !kept.contains(photo.id) {
                try await client.deletePhoto(id: photo.id)
            }
            if kept != step.photos.map(\.id).filter(kept.contains) {
                try await client.sortPhotos(stepID: step.id, kept)
            }
            for photo in photos {
                let caption = captions[photo.id]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if caption != (photo.caption ?? "") {
                    _ = try await client.updateCaption(photoID: photo.id, caption: caption)
                }
            }
        }
    }

    private func delete() {
        run { try await model.client(for: account).deleteStep(id: step.id) }
    }

    private func run(_ action: @escaping () async throws -> Void) {
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                try await action()
                onChange()
                dismiss()
            } catch {
                self.error = ErrorText.message(for: error)
            }
        }
    }
}

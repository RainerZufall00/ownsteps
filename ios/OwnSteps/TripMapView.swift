import MapKit
import OwnStepsKit
import SwiftUI

/// The route on Apple's map ([D18]: MapKit, no key, no cost for the host).
/// The line follows the real way if the trip shows it ([E22]), else it
/// connects the steps in the order they happened. The map fills the trip
/// screen with the step cards below, and both follow each other: a tapped
/// marker brings its card, a swiped card moves the map.
struct TripMapView: View {
    let account: Account
    let trip: Components.Schemas.TripDetail
    let route: Components.Schemas.Route?
    @Binding var selection: Int?
    @Binding var position: MapCameraPosition

    private var located: [Components.Schemas.Step] {
        trip.steps.filter { $0.lat != nil && $0.lon != nil }
    }

    private struct Line: Identifiable {
        let id: Int
        let coordinates: [CLLocationCoordinate2D]
        /// Flights, trains and ships: the direction is known, not the way.
        var dashed = false
    }

    private func lines(through steps: [CLLocationCoordinate2D]) -> [Line] {
        let way = (route?.lines ?? []).enumerated().map { index, line in
            Line(
                id: index,
                coordinates: line.points.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) },
                dashed: line.style == .dashed
            )
        }
        // A line needs two points.
        return (way.isEmpty ? [Line(id: 0, coordinates: steps)] : way).filter { $0.coordinates.count > 1 }
    }

    var body: some View {
        let steps = located
        let coordinates = steps.map { CLLocationCoordinate2D(latitude: $0.lat!, longitude: $0.lon!) }
        let way = lines(through: coordinates)

        Map(position: $position, selection: $selection) {
            // A dark casing carries the white line over bright terrain.
            ForEach(way) { line in
                MapPolyline(coordinates: line.coordinates)
                    .stroke(.black.opacity(0.35), style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
            }
            ForEach(way) { line in
                MapPolyline(coordinates: line.coordinates)
                    .stroke(.white, style: StrokeStyle(
                        lineWidth: 3.5, lineCap: line.dashed ? .butt : .round, lineJoin: .round, dash: line.dashed ? [7, 5] : []
                    ))
            }
            ForEach(Array(steps.enumerated()), id: \.element.id) { offset, step in
                Annotation(step.placeName ?? "", coordinate: coordinates[offset], anchor: .bottom) {
                    StepMarker(account: account, step: step, number: offset + 1, selected: selection == step.id)
                }
                .tag(step.id)
                .annotationTitles(.hidden)
            }
        }
        // Flat on purpose: with `elevation: .realistic` MapKit drew the route
        // but none of the annotations.
        .mapStyle(.hybrid)
        .mapControls {
            MapUserLocationButton()
            MapCompass()
            MapScaleView()
        }
        .overlay(alignment: .bottom) {
            if steps.isEmpty {
                Label("Photos with GPS data put the markers on the map.", systemImage: "map")
                    .font(.footnote.weight(.medium))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .glassEffect(.regular, in: .capsule)
                    .padding()
            }
        }
        .sensoryFeedback(.selection, trigger: selection) { _, new in new != nil }
    }

    /// The trip's main part, or with `whole` every step, also the way there
    /// and back ([E21]) – but never closer than a region, or a trip with one
    /// step would show rooftops.
    static func overview(of trip: Components.Schemas.TripDetail, whole: Bool) -> MapCameraPosition {
        let places = trip.steps.compactMap { step -> CLLocation? in
            guard let lat = step.lat, let lon = step.lon else { return nil }
            return CLLocation(latitude: lat, longitude: lon)
        }
        let points = places[whole ? places.indices : MainPart.range(of: places)].map(\.coordinate)
        guard let first = points.first else { return .automatic }
        var (minLat, maxLat, minLon, maxLon) = (first.latitude, first.latitude, first.longitude, first.longitude)
        for point in points {
            minLat = min(minLat, point.latitude)
            maxLat = max(maxLat, point.latitude)
            minLon = min(minLon, point.longitude)
            maxLon = max(maxLon, point.longitude)
        }
        let center = CLLocationCoordinate2D(latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2)
        let span = MKCoordinateSpan(
            latitudeDelta: max((maxLat - minLat) * 1.3, 0.5),
            longitudeDelta: max((maxLon - minLon) * 1.3, 0.5)
        )
        return .region(MKCoordinateRegion(center: center, span: span))
    }

    /// Close enough to see the place, far enough to see where it lies.
    static func camera(for step: Components.Schemas.Step) -> MapCameraPosition? {
        guard let lat = step.lat, let lon = step.lon else { return nil }
        return .camera(MapCamera(centerCoordinate: CLLocationCoordinate2D(latitude: lat, longitude: lon), distance: 60_000))
    }
}

/// Round photo marker with a white ring, like on the web.
struct StepMarker: View {
    let account: Account
    let step: Components.Schemas.Step
    let number: Int
    let selected: Bool

    var body: some View {
        Group {
            if let photo = step.photos.first {
                RemoteImage(account: account, photo: photo, variant: .thumb)
            } else {
                Text("\(number)").font(.footnote.bold()).foregroundStyle(.white)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color(red: 0.16, green: 0.15, blue: 0.13))
            }
        }
        .frame(width: 44, height: 44)
        .clipShape(.circle)
        .overlay(Circle().stroke(selected ? Color.accentColor : .white, lineWidth: 3))
        .shadow(radius: 4)
        .scaleEffect(selected ? 1.35 : 1, anchor: .bottom)
        .animation(.snappy, value: selected)
    }
}

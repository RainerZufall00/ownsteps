import CoreLocation

/// The part of a trip's route the map opens on.
public enum MainPart {
    /// Shorter jumps never count: a place this close to home is part of the trip.
    private static let minJump: CLLocationDistance = 200_000

    /// The indices of the main part: without the way there and back. A photo
    /// at the airport at home would otherwise zoom a trip through Australia
    /// out to half the world.
    ///
    /// Places at the start or the end are left out if they are all further
    /// from the rest than the rest is wide, and the rest is most of the trip.
    /// As few as possible are left out; far-off places in the middle stay.
    /// Same rule as on the web (`src/lib/main-part.ts`), see [E21].
    public static func range(of places: [CLLocation]) -> Range<Int> {
        let count = places.count
        var part = 0..<count
        guard count > 2 else { return part }
        // widths[i]: the greatest distance within `length` places from place i on.
        var widths = [CLLocationDistance](repeating: 0, count: count)
        for length in 2..<count {
            widths = (0...(count - length)).map { start in
                max(widths[start], widths[start + 1], places[start].distance(from: places[start + length - 1]))
            }
            if length <= count / 2 { continue }
            for start in widths.indices {
                let rest = start..<(start + length)
                let far = max(widths[start], minJump)
                // Quick to check, and almost never the case.
                if start > 0, places[start - 1].distance(from: places[start]) <= far { continue }
                if rest.upperBound < count, places[rest.upperBound - 1].distance(from: places[rest.upperBound]) <= far { continue }
                let left = places[..<start] + places[rest.upperBound...]
                if left.allSatisfy({ place in places[rest].allSatisfy { place.distance(from: $0) > far } }) {
                    part = rest
                }
            }
        }
        return part
    }
}

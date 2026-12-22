import CoreLocation
import Testing
@testable import OwnStepsKit

/// The same trips as in the web's `tests/main-part.test.ts`.
@Suite struct MainPartTests {
    let places: [String: CLLocation] = [
        "FRA": .init(latitude: 50.0, longitude: 8.6), "MUC": .init(latitude: 48.1, longitude: 11.6),
        "DXB": .init(latitude: 25.2, longitude: 55.3), "SYD": .init(latitude: -33.9, longitude: 151.2),
        "MEL": .init(latitude: -37.8, longitude: 145.0), "CNS": .init(latitude: -16.9, longitude: 145.8),
        "PER": .init(latitude: -31.9, longitude: 115.9), "SIN": .init(latitude: 1.35, longitude: 103.8),
        "BKK": .init(latitude: 13.7, longitude: 100.5), "HKT": .init(latitude: 7.9, longitude: 98.3),
        "VRN": .init(latitude: 45.4, longitude: 11.0), "ROM": .init(latitude: 41.9, longitude: 12.5),
        "NAP": .init(latitude: 40.9, longitude: 14.3), "SUV": .init(latitude: -18.1, longitude: 178.4),
        "TVU": .init(latitude: -16.7, longitude: -179.9), "APW": .init(latitude: -13.8, longitude: -171.8),
    ]

    func shown(_ route: String) -> String {
        let names = route.split(separator: " ").map(String.init)
        return names[MainPart.range(of: names.map { places[$0]! })].joined(separator: " ")
    }

    @Test(arguments: [
        ("FRA SYD MEL CNS PER", "SYD MEL CNS PER"),
        ("FRA SYD MEL CNS PER FRA", "SYD MEL CNS PER"),
        ("FRA DXB SYD MEL CNS", "SYD MEL CNS"),
        ("FRA BKK HKT SYD MEL CNS FRA", "BKK HKT SYD MEL CNS"),
        ("FRA SUV TVU APW", "SUV TVU APW"),
    ])
    func leavesOutTheWayThereAndBack(route: String, expected: String) {
        #expect(shown(route) == expected)
    }

    @Test(arguments: ["MUC VRN ROM NAP", "SYD MEL SIN CNS PER", "FRA MUC SYD MEL", "FRA SYD", "SYD SYD SYD", "SYD", ""])
    func keepsEverythingElse(route: String) {
        #expect(shown(route) == route)
    }
}

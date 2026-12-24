import Foundation

/// Names one part of a large file ([E25]) to the background session, which
/// remembers nothing but this string across a relaunch.
struct UploadPartID: Equatable, Sendable {
    var uploadID: String
    var part: Int
    /// Parts the server already had when this round began, for the progress.
    var stored: Int
    var count: Int

    init(uploadID: String, part: Int, stored: Int, count: Int) {
        self.uploadID = uploadID
        self.part = part
        self.stored = stored
        self.count = count
    }

    /// `nil` for the plain ID of a file that goes in one request.
    init?(_ description: String) {
        let fields = description.split(separator: "/")
        guard fields.count == 4, let part = Int(fields[1]), let stored = Int(fields[2]), let count = Int(fields[3]), count > 0
        else { return nil }
        self.init(uploadID: String(fields[0]), part: part, stored: stored, count: count)
    }

    var description: String { "\(uploadID)/\(part)/\(stored)/\(count)" }

    /// The upload a background task belongs to, whole or in parts.
    static func uploadID(of description: String) -> String {
        UploadPartID(description)?.uploadID ?? description
    }
}

/// Adds the parts of an upload up to one progress value.
struct PartProgress {
    private var uploads: [String: (stored: Int, sent: [Int: Double])] = [:]

    /// How much of the whole file is through, 0…1.
    mutating func report(_ part: UploadPartID, _ fraction: Double) -> Double {
        var upload = uploads[part.uploadID] ?? (part.stored, [:])
        // A new round counts what the last one got through as stored.
        if upload.stored != part.stored { upload = (part.stored, [:]) }
        upload.sent[part.part] = fraction
        uploads[part.uploadID] = upload
        return min((Double(part.stored) + upload.sent.values.reduce(0, +)) / Double(part.count), 1)
    }

    func isTracking(_ uploadID: String) -> Bool { uploads[uploadID] != nil }

    mutating func forget(_ uploadID: String) { uploads[uploadID] = nil }
}

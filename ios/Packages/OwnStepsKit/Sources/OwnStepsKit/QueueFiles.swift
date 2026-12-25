import Foundation

/// The upload queue's folder: prepared files, previews and the multipart
/// bodies the background sessions send. It lives in the app group, so the
/// Share Extension can hand files over that the app later keeps track of.
public struct QueueFiles: Sendable {
    public let directory: URL

    public init(directory: URL) {
        self.directory = directory
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    /// Moves a prepared file (and its poster and preview) into the folder
    /// and describes it as an upload.
    func adopt(
        _ item: UploadQueue.NewMedia,
        accountID: UUID,
        tripID: Int,
        index: Int,
        stepClientUUID: String?,
        now: Date
    ) throws -> PendingUpload {
        let uuid = UUID().uuidString.lowercased()
        let fileName = "\(uuid).\(item.file.pathExtension.isEmpty ? "bin" : item.file.pathExtension)"
        try FileManager.default.moveItem(at: item.file, to: url(fileName))
        var posterName: String?
        if let poster = item.poster {
            posterName = "\(uuid)-poster.jpg"
            try FileManager.default.moveItem(at: poster, to: url(posterName!))
        }
        var thumbnailName: String?
        if let thumbnail = item.thumbnail {
            thumbnailName = "\(uuid)-thumb.jpg"
            try FileManager.default.moveItem(at: thumbnail, to: url(thumbnailName!))
        }
        let size = (try? url(fileName).resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
        return PendingUpload(
            clientUUID: uuid,
            accountID: accountID,
            tripID: tripID,
            stepClientUUID: stepClientUUID,
            stepID: nil,
            sortIndex: index,
            assetID: item.assetID,
            fileName: fileName,
            posterName: posterName,
            thumbnailName: thumbnailName,
            mime: item.mime,
            durationMs: item.durationMs,
            byteCount: Int64(size),
            state: .queued,
            attempts: 0,
            notBefore: nil,
            lastError: nil,
            photoID: nil,
            createdAt: now,
            caption: item.caption
        )
    }

    /// The multipart body is written once and kept until the upload
    /// succeeded, so retries don't need the original files any more.
    func bodyFile(for upload: PendingUpload) throws -> (url: URL, contentType: String) {
        let body = url("\(upload.clientUUID).body")
        let boundaryFile = url("\(upload.clientUUID).boundary")
        if FileManager.default.fileExists(atPath: body.path(percentEncoded: false)),
           let boundary = try? String(contentsOf: boundaryFile, encoding: .utf8)
        {
            return (body, MultipartBody(boundary: boundary).contentType)
        }

        // The server took parts before and doesn't any more.
        try join(upload)
        let multipart = MultipartBody()
        let file = url(upload.fileName)
        try multipart.write(
            [.file(name: "file", fileName: upload.fileName, mime: upload.mime, url: file)] + fields(of: upload),
            to: body
        )
        try multipart.boundary.write(to: boundaryFile, atomically: true, encoding: .utf8)

        // The body holds everything now.
        try? FileManager.default.removeItem(at: file)
        if let poster = upload.posterName {
            try? FileManager.default.removeItem(at: url(poster))
        }
        return (body, multipart.contentType)
    }

    private func fields(of upload: PendingUpload) -> [MultipartBody.Part] {
        var parts: [MultipartBody.Part] = [
            .field(name: "clientUuid", value: upload.clientUUID),
            // They arrive in any order; the server puts them back in theirs ([E24]).
            .field(name: "batch", value: upload.batch),
            .field(name: "batchIndex", value: String(upload.sortIndex)),
        ]
        if let poster = upload.posterName {
            parts.append(.file(name: "poster", fileName: poster, mime: "image/jpeg", url: url(poster)))
        }
        if let duration = upload.durationMs {
            parts.append(.field(name: "durationMs", value: String(duration)))
        }
        if let caption = upload.caption, !caption.isEmpty {
            parts.append(.field(name: "caption", value: caption))
        }
        return parts
    }

    // MARK: Large files in parts ([E25])

    /// Whether the upload can still go in parts: not once its multipart body
    /// is written, e.g. by the Share Extension.
    func canSplit(_ upload: PendingUpload) -> Bool {
        !FileManager.default.fileExists(atPath: url("\(upload.clientUUID).body").path(percentEncoded: false))
    }

    func partURL(_ upload: PendingUpload, _ part: Int, partBytes: Int) -> URL {
        url("\(upload.clientUUID).\(partBytes).part\(part)")
    }

    /// Cuts the prepared file into the parts the background session sends –
    /// it only uploads whole files. From the end, and the file gets shorter
    /// each time: a long video never takes up its size twice, and a split
    /// that was interrupted just goes on. Returns the number of parts.
    func split(_ upload: PendingUpload, partBytes: Int) throws -> Int {
        let total = Int(upload.byteCount)
        let count = (total + partBytes - 1) / partBytes
        // Cut for a server with another part size.
        if partNames(of: upload).contains(where: { $0.partBytes != partBytes }) { try join(upload) }

        let file = url(upload.fileName)
        while let length = size(of: file) {
            let part = max(length - 1, 0) / partBytes
            let destination = partURL(upload, part, partBytes: partBytes)
            try? FileManager.default.removeItem(at: destination)
            guard part > 0 else {
                try FileManager.default.moveItem(at: file, to: destination)
                break
            }
            FileManager.default.createFile(atPath: destination.path(percentEncoded: false), contents: nil)
            let input = try FileHandle(forUpdating: file)
            defer { try? input.close() }
            try input.seek(toOffset: UInt64(part * partBytes))
            try append(input, to: destination)
            try input.truncate(atOffset: UInt64(part * partBytes))
        }
        return count
    }

    /// Puts the parts back together, if there are any.
    private func join(_ upload: PendingUpload) throws {
        let parts = partNames(of: upload)
        guard let partBytes = parts.first?.partBytes else { return }
        let file = url(upload.fileName)
        if size(of: file) == nil {
            try FileManager.default.moveItem(at: partURL(upload, 0, partBytes: partBytes), to: file)
        }
        while let length = size(of: file), length < Int(upload.byteCount) {
            // What an interrupted join left of a part goes first.
            let part = length / partBytes
            let output = try FileHandle(forUpdating: file)
            try output.truncate(atOffset: UInt64(part * partBytes))
            try output.close()
            let source = partURL(upload, part, partBytes: partBytes)
            let input = try FileHandle(forReadingFrom: source)
            defer { try? input.close() }
            try append(input, to: file)
            try? FileManager.default.removeItem(at: source)
        }
        parts.forEach { try? FileManager.default.removeItem(at: url($0.name)) }
    }

    private func partNames(of upload: PendingUpload) -> [(name: String, partBytes: Int)] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path(percentEncoded: false))) ?? []
        return names.compactMap { name in
            let fields = name.split(separator: ".")
            guard fields.count == 3, fields[0] == upload.clientUUID, fields[2].hasPrefix("part"), let bytes = Int(fields[1])
            else { return nil }
            return (name, bytes)
        }
    }

    /// `nil` when there's no such file.
    private func size(of file: URL) -> Int? {
        let attributes = try? FileManager.default.attributesOfItem(atPath: file.path(percentEncoded: false))
        return (attributes?[.size] as? NSNumber)?.intValue
    }

    /// Copies the rest of `input` to the end of a file, a megabyte at a time.
    private func append(_ input: FileHandle, to destination: URL) throws {
        let output = try FileHandle(forWritingTo: destination)
        defer { try? output.close() }
        try output.seekToEnd()
        while let chunk = try input.read(upToCount: 1 << 20), !chunk.isEmpty {
            try output.write(contentsOf: chunk)
        }
    }

    /// The request after the last part: everything but the file itself.
    func finishBody(for upload: PendingUpload) throws -> (url: URL, contentType: String) {
        let body = url("\(upload.clientUUID).finish")
        let multipart = MultipartBody()
        try multipart.write([
            .field(name: "uploadId", value: upload.clientUUID),
            .field(name: "fileName", value: upload.fileName),
            .field(name: "mimeType", value: upload.mime),
            .field(name: "size", value: String(upload.byteCount)),
        ] + fields(of: upload), to: body)
        return (body, multipart.contentType)
    }

    func removeFiles(of upload: PendingUpload) {
        for name in [
            upload.fileName, upload.posterName, upload.thumbnailName,
            "\(upload.clientUUID).body", "\(upload.clientUUID).boundary", "\(upload.clientUUID).finish",
        ] + partNames(of: upload).map(\.name) {
            guard let name else { continue }
            try? FileManager.default.removeItem(at: url(name))
        }
    }

    func url(_ name: String) -> URL {
        directory.appending(path: name)
    }
}

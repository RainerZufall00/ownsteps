package de.ownsteps.app.data

import de.ownsteps.app.api.ApiError
import de.ownsteps.app.api.ServerClient
import de.ownsteps.app.api.TravelLeg
import de.ownsteps.app.api.addFile
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okio.Buffer
import okio.BufferedSink
import okio.FileSystem
import okio.ForwardingSink
import okio.Path.Companion.toOkioPath
import okio.buffer
import java.io.File
import java.time.Instant
import java.util.UUID
import kotlin.coroutines.cancellation.CancellationException
import kotlin.math.min
import kotlin.math.pow

/** A photo or video ready for the queue: files in the cache folder, plus what was read from them. */
data class PreparedMedia(
    /** JPEG, or the (compressed) video. */
    val file: File,
    val mime: String,
    /** Videos only: the poster frame as JPEG. */
    val poster: File? = null,
    /** A small JPEG shown until the server has the photo. */
    val thumbnail: File? = null,
    val durationMs: Long? = null,
    /** The media store item, for photo suggestions ([D22]). */
    val assetId: String? = null,
    val takenAt: Instant? = null,
    val lat: Double? = null,
    val lon: Double? = null,
) {
    val isVideo get() = mime.startsWith("video/")
    val hasPlace get() = lat != null && lon != null

    /** Deletes the files again, e.g. when the user cancels. */
    fun discard() = listOfNotNull(file, poster, thumbnail).forEach(File::delete)
}

/** What's still on the way for one trip, for the trip screen. */
data class UploadSnapshot(
    /** Steps the server doesn't have yet. */
    val localSteps: List<LocalStep> = emptyList(),
    /** Uploads still pending for steps the server already has. */
    val uploadsByStepId: Map<Long, List<PendingUpload>> = emptyMap(),
) {
    data class LocalStep(val step: PendingStep, val uploads: List<PendingUpload>)

    /**
     * Failed uploads for steps that aren't among the server's [stepIds] any
     * more. No card is left to retry or remove them on, so they would count
     * as failed forever. Compare with a trip fetched after this snapshot – an
     * older one may lack a step that has just been created.
     */
    fun orphans(stepIds: Set<Long>) =
        uploadsByStepId.filterKeys { it !in stepIds }.values.flatten().filter { it.state == PendingUpload.State.FAILED }

    /** The server turned an upload down because its step is gone. */
    val missesStep get() = uploadsByStepId.values.flatten().any { it.lastError == "step_not_found" }
}

/**
 * The way steps and photos written on the road reach the server ([D19]).
 *
 * Everything is recorded in the database first, so nothing is lost when the
 * app is closed or the connection drops. [process] – run by the upload
 * worker – then works through it: create the steps the server doesn't have
 * yet (idempotent through the client UUID), then send every file, streamed
 * from disk, one after the other.
 */
class UploadQueue(
    private val dao: QueueDao,
    private val directory: File,
    private val clientFor: (accountId: String) -> ServerClient?,
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val mutex = Mutex()
    private val progressState = MutableStateFlow<Map<String, Float>>(emptyMap())

    /** Progress of the upload in flight, 0…1 by upload ID. Only in memory. */
    val progress: StateFlow<Map<String, Float>> = progressState.asStateFlow()

    init {
        directory.mkdirs()
    }

    // Adding

    /** A new step with its media and their captions. Returns the step's client UUID. */
    suspend fun enqueueStep(
        accountId: String,
        tripId: Long,
        body: String,
        placeName: String?,
        lat: Double?,
        lon: Double?,
        occurredAt: Instant,
        media: List<Pair<PreparedMedia, String?>>,
        legs: List<TravelLeg>? = null,
    ): String {
        val text = body.trim()
        val place = placeName?.trim()?.ifEmpty { null }
        val step = PendingStep(
            clientUuid = newId(), accountId = accountId, tripId = tripId, body = text, placeName = place,
            lat = lat, lon = lon, occurredAt = occurredAt.toEpochMilli(),
            // A step without text or place appears with its first photo ([E7]).
            publish = text.isNotEmpty() || place != null,
            createdAt = now(),
            legs = legs,
        )
        dao.insert(step, adopt(media, accountId, tripId, stepClientUuid = step.clientUuid, stepId = null))
        return step.clientUuid
    }

    /** More photos for a step the server already has. */
    suspend fun enqueueMedia(accountId: String, tripId: Long, stepId: Long, media: List<Pair<PreparedMedia, String?>>) =
        dao.insert(adopt(media, accountId, tripId, stepClientUuid = null, stepId = stepId))

    /** Moves the prepared files into the queue's folder and describes them as uploads. */
    private fun adopt(
        media: List<Pair<PreparedMedia, String?>>,
        accountId: String,
        tripId: Long,
        stepClientUuid: String?,
        stepId: Long?,
        createdAt: Long = now(),
    ) = media.mapIndexed { index, (item, caption) ->
        val id = newId()
        PendingUpload(
            clientUuid = id, accountId = accountId, tripId = tripId, stepClientUuid = stepClientUuid, stepId = stepId,
            sortIndex = index, assetId = item.assetId,
            fileName = move(item.file, "$id.${item.file.extension.ifEmpty { "bin" }}")!!,
            posterName = move(item.poster, "$id-poster.jpg"),
            thumbnailName = move(item.thumbnail, "$id-thumb.jpg"),
            mime = item.mime, durationMs = item.durationMs,
            caption = caption?.trim()?.ifEmpty { null },
            createdAt = createdAt,
        )
    }

    private fun move(file: File?, name: String): String? {
        file ?: return null
        val target = File(directory, name)
        if (!file.renameTo(target)) {
            file.copyTo(target, overwrite = true)
            file.delete()
        }
        return name
    }

    // Working through

    /**
     * Creates missing steps and sends every upload that's due. Returns when
     * to try again what didn't get through (epoch ms), if anything.
     */
    suspend fun process(): Long? = mutex.withLock {
        // Only this runs uploads; one marked as running was cut off.
        dao.resetInterrupted()
        val waiting = createSteps()
        sendUploads(waiting.map { it.accountId }.toMutableSet())
        (waiting.map { now() + stepRetryDelay(now() - it.createdAt) } + listOfNotNull(dao.nextRetry(now()))).minOrNull()
    }

    /** The first step of every account whose server can't be reached – no point trying its files then. */
    private suspend fun createSteps(): List<PendingStep> {
        val waiting = mutableListOf<PendingStep>()
        for (step in dao.stepsToCreate()) {
            if (waiting.any { it.accountId == step.accountId }) continue
            val client = clientFor(step.accountId) ?: continue
            try {
                val created = client.createStep(
                    step.tripId, step.clientUuid, step.body, step.placeName, step.lat, step.lon,
                    Instant.ofEpochMilli(step.occurredAt), step.publish, step.legs,
                )
                dao.update(step.copy(serverStepId = created.id, lastError = null))
                dao.attach(step.clientUuid, created.id)
                dao.cleanUp()
            } catch (error: ApiError) {
                if (isTransient(error)) waiting += step
                else dao.update(step.copy(lastError = error.code ?: "unexpected"))
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                // Offline or server trouble: the next run tries again.
                waiting += step
            }
        }
        return waiting
    }

    /** Leaves out the [unreachable] accounts, so one server that's down doesn't hold up the others. */
    private suspend fun sendUploads(unreachable: MutableSet<String>) {
        while (true) {
            val upload = dao.dueUploads(now()).firstOrNull { it.accountId !in unreachable } ?: return
            if (!send(upload)) unreachable += upload.accountId
        }
    }

    /** False when the connection failed – the account's other uploads wait for the next run. */
    private suspend fun send(upload: PendingUpload): Boolean {
        val client = clientFor(upload.accountId)
        val file = File(directory, upload.fileName)
        if (client == null || !file.exists()) {
            dao.update(upload.copy(state = PendingUpload.State.FAILED, lastError = if (client == null) "not_signed_in" else "file_missing"))
            return true
        }
        dao.update(upload.copy(state = PendingUpload.State.UPLOADING))
        // Starts over with every part that got through: a long video on a bad
        // line isn't put off longer and longer while it's moving.
        var attempts = upload.attempts
        return try {
            val inParts = file.length() > IN_PARTS_FROM && sendParts(client, upload, file) { attempts = 0 }
            val photoId = client.uploadMedia(upload.stepId!!, body(upload, file, inParts))
            upload.assetId?.let { dao.markUploaded(UploadedAsset(upload.accountId, it, photoId, now())) }
            dao.deleteUpload(upload.clientUuid)
            removeFiles(upload)
            dao.cleanUp()
            true
        } catch (error: ApiError) {
            val status = (error as? ApiError.Problem)?.status ?: (error as? ApiError.Unexpected)?.status ?: 0
            if (status in 400..499 && status !in retryableStatuses && error.code != "upload_incomplete") {
                // A retry won't change "too large" or "unsupported format".
                dao.update(upload.copy(state = PendingUpload.State.FAILED, lastError = error.code ?: "http_$status"))
            } else {
                retryLater(upload, attempts + 1, if (status == 401) "not_signed_in" else error.code ?: "network")
            }
            true
        } catch (error: CancellationException) {
            // Stopped by the system: the row goes back to the queue on the next run.
            throw error
        } catch (_: Exception) {
            retryLater(upload, attempts + 1, "network")
            false
        } finally {
            progressState.update { it - upload.clientUuid }
        }
    }

    /**
     * Sends what the server doesn't have yet of a large file ([E25]), so one
     * that broke off goes on where it stopped. False when the server takes
     * files only whole.
     */
    private suspend fun sendParts(client: ServerClient, upload: PendingUpload, file: File, onPart: () -> Unit): Boolean {
        val stored = client.uploadParts(upload.clientUuid) ?: return false
        if (stored.done) return true
        val size = file.length()
        for (part in 0..((size - 1) / stored.partBytes).toInt()) {
            if (part in stored.parts) continue
            val offset = part * stored.partBytes
            val length = min(stored.partBytes, size - offset)
            client.uploadPart(upload.clientUuid, part, ProgressBody(FileSlice(file, offset, length)) { fraction ->
                progressState.update { it + (upload.clientUuid to (offset + fraction * length) / size) }
            })
            onPart()
        }
        return true
    }

    private suspend fun retryLater(upload: PendingUpload, attempts: Int, reason: String) {
        dao.update(upload.copy(state = PendingUpload.State.QUEUED, attempts = attempts, lastError = reason, notBefore = now() + backoff(attempts)))
    }

    private fun body(upload: PendingUpload, file: File, inParts: Boolean): RequestBody {
        val multipart = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("clientUuid", upload.clientUuid)
            // One that's tried again arrives after the others; the server puts it in its place ([E24]).
            .addFormDataPart("batch", upload.batch)
            .addFormDataPart("batchIndex", upload.sortIndex.toString())
        if (inParts) {
            multipart.addFormDataPart("uploadId", upload.clientUuid)
                .addFormDataPart("fileName", file.name)
                .addFormDataPart("mimeType", upload.mime)
                .addFormDataPart("size", file.length().toString())
        } else {
            multipart.addFile("file", file, upload.mime)
        }
        upload.posterName?.let { multipart.addFile("poster", File(directory, it), "image/jpeg") }
        upload.durationMs?.let { multipart.addFormDataPart("durationMs", it.toString()) }
        upload.caption?.let { multipart.addFormDataPart("caption", it) }
        // After the parts there's only the poster left – the bar stays full.
        if (inParts) return multipart.build()
        return ProgressBody(multipart.build()) { fraction ->
            progressState.update { it + (upload.clientUuid to fraction) }
        }
    }

    // Managing

    /** Gives a failed upload another try. */
    suspend fun retry(id: String) {
        dao.upload(id)?.let { dao.update(it.copy(state = PendingUpload.State.QUEUED, notBefore = null, lastError = null)) }
    }

    suspend fun remove(id: String) {
        dao.upload(id)?.let {
            dao.deleteUpload(id)
            removeFiles(it)
            dao.cleanUp()
        }
    }

    /** Throws away a step that never reached the server, with its media. */
    suspend fun removeStep(clientUuid: String) {
        val uploads = dao.uploadsOfStep(clientUuid)
        dao.deleteStep(clientUuid)
        uploads.forEach(::removeFiles)
    }

    /**
     * A deleted trip takes what was still queued for it along; signing out
     * ([tripId] null) forgets the account's queue and its photo bookkeeping.
     */
    suspend fun removeAll(accountId: String, tripId: Long? = null) {
        val uploads = dao.uploadsOf(accountId, tripId)
        dao.removeAll(accountId, tripId, assetsToo = tripId == null)
        uploads.forEach(::removeFiles)
    }

    /** Whether the account still has something on its way – what must not vanish on a server sign-out. */
    suspend fun hasPending(accountId: String) = dao.hasPending(accountId)

    suspend fun knownAssets(accountId: String) = dao.knownAssets(accountId).toSet()

    suspend fun ignore(accountId: String, assetIds: List<String>) = dao.ignore(assetIds.map { IgnoredAsset(accountId, it) })

    fun thumbnail(upload: PendingUpload): File? = upload.thumbnailName?.let { File(directory, it) }

    /** Keeps the trip screen up to date while uploads move along. */
    fun observe(accountId: String, tripId: Long): Flow<UploadSnapshot> =
        combine(dao.observeSteps(accountId, tripId), dao.observeUploads(accountId, tripId), ::snapshot).distinctUntilChanged()

    /** Everything on its way, across accounts and trips – for the app-wide upload indicator. */
    fun observeAll(): Flow<UploadOverview> =
        combine(dao.observeUnsentSteps(), dao.observeAllUploads(), ::UploadOverview).distinctUntilChanged()

    private fun removeFiles(upload: PendingUpload) =
        listOfNotNull(upload.fileName, upload.posterName, upload.thumbnailName).forEach { File(directory, it).delete() }

    companion object {
        /** Client errors a later attempt can get past: signed out (until the next sign-in), timeout, rate limit. */
        private val retryableStatuses = setOf(401, 408, 429)

        fun isTransient(error: ApiError): Boolean = when (error) {
            is ApiError.Problem -> error.status >= 500 || error.status in retryableStatuses
            is ApiError.Unexpected -> error.status >= 500 || error.status == 0
            else -> false
        }

        /** 30 s, 1 min, 2 min … capped at an hour. */
        fun backoff(attempts: Int): Long = min(30_000 * 2.0.pow(maxOf(attempts - 1, 0)), 3_600_000.0).toLong()

        /** A step is tried again soon while it's new, and hourly once it has waited long. */
        fun stepRetryDelay(age: Long): Long = age.coerceIn(30_000, 3_600_000)

        fun snapshot(steps: List<PendingStep>, uploads: List<PendingUpload>): UploadSnapshot {
            val local = steps.filter { it.serverStepId == null }
            val localIds = local.map { it.clientUuid }.toSet()
            return UploadSnapshot(
                localSteps = local.sortedByDescending { it.occurredAt }.map { step ->
                    UploadSnapshot.LocalStep(step, uploads.filter { it.stepClientUuid == step.clientUuid })
                },
                uploadsByStepId = uploads
                    .filter { it.stepId != null && it.stepClientUuid !in localIds }
                    .groupBy { it.stepId!! },
            )
        }

        /** Up to here a file goes in one request: starting over costs little. */
        private const val IN_PARTS_FROM = 8L * 1024 * 1024

        private fun newId() = UUID.randomUUID().toString()
    }
}

/** A stretch of a file, streamed from disk. */
private class FileSlice(private val file: File, private val offset: Long, private val length: Long) : RequestBody() {
    override fun contentType() = "application/octet-stream".toMediaType()
    override fun contentLength() = length

    override fun writeTo(sink: BufferedSink) {
        FileSystem.SYSTEM.openReadOnly(file.toOkioPath()).use { handle ->
            handle.source(offset).buffer().use { sink.write(it, length) }
        }
    }
}

/** Reports how much of a request body went out – at most once per whole percent. */
private class ProgressBody(private val delegate: RequestBody, private val report: (Float) -> Unit) : RequestBody() {
    override fun contentType(): MediaType? = delegate.contentType()
    override fun contentLength() = delegate.contentLength()

    override fun writeTo(sink: BufferedSink) {
        val total = contentLength().toFloat()
        var sent = 0L
        var reported = -1
        val counting = object : ForwardingSink(sink) {
            override fun write(source: Buffer, byteCount: Long) {
                super.write(source, byteCount)
                sent += byteCount
                val percent = (sent * 100 / total).toInt()
                if (total > 0 && percent != reported) {
                    reported = percent
                    report(sent / total)
                }
            }
        }.buffer()
        delegate.writeTo(counting)
        counting.flush()
    }
}

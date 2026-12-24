package de.ownsteps.app.api

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import java.time.Instant
import java.time.OffsetDateTime

/**
 * The parts of `/api/v1` (see the server's `openapi.json`) the app uses.
 * Unknown fields are ignored – the API is only ever extended ([D13]) – and
 * nulls are left out when sending, so a `null` in a patch keeps the value
 * on the server while `""` clears it.
 */
val ApiJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
}

/** ISO-8601 with milliseconds and a zone ("…T08:30:00.000Z"), as the server writes it. */
object InstantSerializer : KSerializer<Instant> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("Instant", PrimitiveKind.STRING)
    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())
    override fun deserialize(decoder: Decoder): Instant = OffsetDateTime.parse(decoder.decodeString()).toInstant()
}

typealias Timestamp = @Serializable(InstantSerializer::class) Instant

@Serializable
data class Info(
    val name: String,
    val version: String,
    val apiVersion: Int,
    val minAppVersion: String,
    val setupComplete: Boolean,
    val timeZone: String,
    val auth: AuthMethods,
    val features: List<String> = emptyList(),
)

@Serializable
data class AuthMethods(val password: Boolean, val oidc: Boolean, val oidcLabel: String? = null)

@Serializable
data class User(val id: Long, val name: String, val email: String)

@Serializable
data class AuthorToken(val token: String, val user: User)

/** Only included for authors. */
@Serializable
data class Share(val enabled: Boolean, val url: String, val hasPassword: Boolean)

@Serializable
enum class MediaType {
    @SerialName("photo") PHOTO,
    @SerialName("video") VIDEO,
}

/** A photo or video. Files: `GET /api/v1/photos/{id}/{variant}`. */
@Serializable
data class Photo(
    val id: Long,
    val width: Int,
    val height: Int,
    val placeholder: String? = null,
    val caption: String? = null,
    val mediaType: MediaType = MediaType.PHOTO,
    val durationMs: Long? = null,
    val takenAt: Timestamp? = null,
    val lat: Double? = null,
    val lon: Double? = null,
    val clientUuid: String? = null,
    val fileKey: String,
) {
    val isVideo get() = mediaType == MediaType.VIDEO
}

/** The sizes the server keeps per photo; for videos the images show the poster frame. */
enum class Variant(val path: String) {
    /** 480 px – grids and map markers. */
    THUMB("thumb"),
    /** 1280 px – cards; kept for offline reading ([D22]). */
    MEDIUM("medium"),
    /** 2400 px – full screen. */
    LARGE("large"),
    VIDEO("video"),
}

@Serializable
data class Trip(
    val id: Long,
    val title: String,
    val summary: String? = null,
    /** Calendar days ("2026-07-01") in the server's time zone. */
    val startDate: String? = null,
    val endDate: String? = null,
    val coverPhotoId: Long? = null,
    val stepCount: Int = 0,
    val photoCount: Int = 0,
    val firstStepAt: Timestamp? = null,
    val lastStepAt: Timestamp? = null,
    val updatedAt: Timestamp,
    val share: Share? = null,
    val cover: Photo? = null,
)

/**
 * A trip with its steps, oldest first ([E13]). On the wire it's one flat
 * object; here the trip part is a plain [Trip], so lists, forms and the
 * trip screen share one type instead of copying fields between two.
 * [route] and [reactions] come from their own endpoints and are kept with
 * the offline copy.
 */
@Serializable(TripDetailSerializer::class)
data class TripDetail(val trip: Trip, val steps: List<Step>, val route: Route? = null, val reactions: TripReactions? = null) {
    val id get() = trip.id
}

object TripDetailSerializer : KSerializer<TripDetail> {
    override val descriptor: SerialDescriptor = JsonObject.serializer().descriptor

    override fun deserialize(decoder: Decoder): TripDetail {
        val json = (decoder as JsonDecoder).json
        val element = decoder.decodeJsonElement().jsonObject
        return TripDetail(
            trip = json.decodeFromJsonElement(Trip.serializer(), element),
            steps = element["steps"]?.let { json.decodeFromJsonElement(StepList, it) } ?: emptyList(),
            route = element["route"]?.let { json.decodeFromJsonElement(Route.serializer(), it) },
            reactions = element["reactions"]?.let { json.decodeFromJsonElement(TripReactions.serializer(), it) },
        )
    }

    override fun serialize(encoder: Encoder, value: TripDetail) {
        val json = (encoder as JsonEncoder).json
        val trip = json.encodeToJsonElement(Trip.serializer(), value.trip).jsonObject
        encoder.encodeJsonElement(buildJsonObject {
            trip.forEach { (key, element) -> put(key, element) }
            put("steps", json.encodeToJsonElement(StepList, value.steps))
            value.route?.let { put("route", json.encodeToJsonElement(Route.serializer(), it)) }
            value.reactions?.let { put("reactions", json.encodeToJsonElement(TripReactions.serializer(), it)) }
        })
    }

    private val StepList = kotlinx.serialization.builtins.ListSerializer(Step.serializer())
}

@Serializable
data class Step(
    val id: Long,
    val tripId: Long,
    val clientUuid: String? = null,
    val body: String = "",
    val placeName: String? = null,
    val countryCode: String? = null,
    val lat: Double? = null,
    val lon: Double? = null,
    val occurredAt: Timestamp,
    val updatedAt: Timestamp,
    val photos: List<Photo> = emptyList(),
    val comments: List<Comment> = emptyList(),
    /** Authors only: how many readers saw the step ([D28]). */
    val viewCount: Int? = null,
) {
    val hasPlace get() = lat != null && lon != null
    val position get() = if (lat != null && lon != null) lat to lon else null
}

/** What a step can be reacted to with, in the order shown ([E23]). */
@Serializable
enum class Reaction(val emoji: String) {
    @SerialName("heart") HEART("❤️"),
    @SerialName("thumbs_up") THUMBS_UP("👍"),
    @SerialName("laugh") LAUGH("😂"),
    @SerialName("wow") WOW("😮"),
}

/**
 * How people reacted to a trip's steps ([E23]). A kind this app doesn't know
 * yet is null and isn't shown.
 */
@Serializable
data class TripReactions(
    val enabled: Boolean,
    /** Only steps somebody reacted to. */
    val steps: List<OfStep> = emptyList(),
) {
    @Serializable
    data class OfStep(
        val stepId: Long,
        val counts: List<Count> = emptyList(),
        /** This account's or reader's own. */
        val mine: Reaction? = null,
        /** Authors only. */
        val people: List<Person> = emptyList(),
    ) {
        fun count(reaction: Reaction) = counts.firstOrNull { it.reaction == reaction }?.count ?: 0
    }

    @Serializable
    data class Count(val reaction: Reaction? = null, val count: Int)

    /** No name: someone who opened the share link. */
    @Serializable
    data class Person(val reaction: Reaction? = null, val name: String? = null)

    /** Null while switched off. */
    fun of(stepId: Long): OfStep? = if (enabled) steps.firstOrNull { it.stepId == stepId } ?: OfStep(stepId) else null

    /** With one's own reaction to a step changed, until the server's numbers arrive. */
    fun with(stepId: Long, mine: Reaction?): TripReactions {
        val old = of(stepId) ?: return this
        val counts = Reaction.entries.mapNotNull { reaction ->
            val count = old.count(reaction) + (if (reaction == mine) 1 else 0) - (if (reaction == old.mine) 1 else 0)
            if (count > 0) Count(reaction, count) else null
        }
        return copy(steps = steps.filterNot { it.stepId == stepId } + old.copy(counts = counts, mine = mine))
    }
}

/** The trip in numbers ([E26]). */
@Serializable
data class Recap(
    val days: Int? = null,
    /** ISO codes in the order the countries were reached. */
    val countries: List<String> = emptyList(),
    val places: Int = 0,
    val photos: Int = 0,
    val videos: Int = 0,
    val distance: Distance,
    val farthest: Farthest? = null,
    val longestLeg: Leg? = null,
    val favourite: Favourite? = null,
) {
    @Serializable
    data class Distance(
        val meters: Long,
        /** Some of it is only a straight line. */
        val estimated: Boolean,
        /** Longest first. */
        val byMode: List<Mode> = emptyList(),
    )

    /** [by] is a [TravelMode], [TRACK] or [UNKNOWN]. */
    @Serializable
    data class Mode(val by: String, val meters: Long)

    @Serializable
    data class Farthest(val stepId: Long, val meters: Long)

    @Serializable
    data class Leg(val fromStepId: Long, val stepId: Long, val meters: Long)

    @Serializable
    data class Favourite(val stepId: Long, val reactions: Int)

    /** Whether anybody said how the travellers got around. */
    val showsModes get() = distance.byMode.any { it.by != UNKNOWN }

    companion object {
        const val TRACK = "track"
        const val UNKNOWN = "unknown"

        /** "NO" → 🇳🇴 */
        fun flag(country: String) = country.map { String(Character.toChars(0x1F1A5 + it.code)) }.joinToString("")
    }
}

/** How someone got to a step from the one before. */
@Serializable
enum class TravelMode {
    @SerialName("car") CAR,
    @SerialName("bike") BIKE,
    @SerialName("foot") FOOT,
    @SerialName("train") TRAIN,
    @SerialName("ship") SHIP,
    @SerialName("flight") FLIGHT,
}

/** Where the travellers changed, e.g. an airport – not a step of the trip. */
@Serializable
data class TravelStop(val name: String, val lat: Double, val lon: Double)

/**
 * A stretch of the way to a step with one means of travel; a mode this app
 * doesn't know yet is null. The last one has no [to], it ends at the step.
 */
@Serializable
data class TravelLeg(val mode: TravelMode? = null, val to: TravelStop? = null)

/** The way between a trip's steps, worked out by the server ([E22]). */
@Serializable
data class Route(
    val enabled: Boolean,
    /** Drawn instead of straight lines from step to step; empty while switched off. */
    val lines: List<Line> = emptyList(),
    /** Some roads come from a routing service that must be credited. */
    val creditRouting: Boolean = false,
    /** Authors only. */
    val tracks: List<Track> = emptyList(),
    val legs: List<StepLegs> = emptyList(),
) {
    @Serializable
    data class Line(
        val style: Style = Style.SOLID,
        /** `[longitude, latitude]` pairs. */
        val points: List<List<Double>>,
    )

    @Serializable
    enum class Style {
        @SerialName("solid") SOLID,
        @SerialName("dashed") DASHED,
    }

    /** How the travellers got to [stepId]. */
    @Serializable
    data class StepLegs(val stepId: Long, val legs: List<TravelLeg> = emptyList())
}

/** An imported GPX file. */
@Serializable
data class Track(val id: Long, val name: String, val startedAt: Timestamp? = null)

@Serializable
data class Comment(
    val id: Long,
    val stepId: Long,
    val authorName: String,
    val body: String,
    val createdAt: Timestamp,
    /** Written by this account or reader device; null from servers before 0.6. */
    val isOwn: Boolean? = null,
    /** The comment this one answers. Threads are one level deep. */
    val parentId: Long? = null,
    /** Written with an author's account, for the badge. */
    val fromAuthor: Boolean = false,
)

@Serializable
data class Viewer(
    val id: Long,
    val tripId: Long,
    val name: String,
    val deviceName: String? = null,
    val createdAt: Timestamp,
    val lastSeenAt: Timestamp? = null,
)

@Serializable
data class ViewerToken(val token: String, val viewer: Viewer, val trip: Trip)

@Serializable
data class ImmichConnection(
    val connected: Boolean,
    val url: String? = null,
    val name: String? = null,
    val problem: String? = null,
)

@Serializable
data class ImmichStatus(
    val connected: Boolean,
    val state: State = State.IDLE,
    val done: Int = 0,
    val total: Int = 0,
    val albumUrl: String? = null,
    val error: String? = null,
) {
    @Serializable
    enum class State {
        @SerialName("idle") IDLE,
        @SerialName("running") RUNNING,
        @SerialName("done") DONE,
        @SerialName("failed") FAILED,
    }
}

@Serializable
data class ChangeFeed(val cursor: Long, val hasMore: Boolean, val changes: List<Change>) {
    /** Only which trip changed matters – it's fetched again as a whole. */
    @Serializable
    data class Change(val tripId: Long)
}

@Serializable
data class Page<T>(val items: List<T>)

@Serializable
internal data class ProblemBody(val code: String)

// Request bodies

@Serializable
internal data class TokenRequest(val email: String, val password: String, val deviceName: String)

@Serializable
internal data class OidcExchange(val code: String, val codeVerifier: String)

/** Creating a trip (title required) or patching it (everything optional). */
@Serializable
data class TripFields(
    val title: String? = null,
    val summary: String? = null,
    val startDate: String? = null,
    val endDate: String? = null,
    val shareEnabled: Boolean? = null,
    val showRoute: Boolean? = null,
    val showReactions: Boolean? = null,
)

@Serializable
internal data class StepCreate(
    val clientUuid: String,
    val body: String,
    val placeName: String?,
    val lat: Double?,
    val lon: Double?,
    val occurredAt: Timestamp,
    val publish: Boolean,
    val legs: List<TravelLeg>?,
)

/** Empty: not said. */
@Serializable
internal data class LegsUpdate(val legs: List<TravelLeg>)

@Serializable
data class StepPatch(
    val body: String? = null,
    val placeName: String? = null,
    val lat: Double? = null,
    val lon: Double? = null,
    /** Swaps only the day; the server keeps the time of day ([E14]). */
    val occurredDate: String? = null,
)

@Serializable
internal data class CommentCreate(val body: String, val parentId: Long? = null)

@Serializable
internal data class PhotoOrder(val photoIds: List<Long>)

@Serializable
internal data class ReactionSet(val reaction: Reaction)

@Serializable
internal data class PhotoPatch(val caption: String)

@Serializable
internal data class Redeem(val shareLink: String, val password: String?, val name: String, val deviceName: String)

@Serializable
internal data class StepViews(val stepIds: List<Long>)

@Serializable
internal data class ImmichConnect(val url: String, val apiKey: String)

@Serializable
internal data class MePatch(val name: String)

/** What the server already has of a file sent in parts. */
@Serializable
data class UploadParts(
    /** Size of every part but the last. */
    val partBytes: Long,
    val parts: Set<Int> = emptySet(),
    /** The photo or video exists already; only the answer got lost. */
    val done: Boolean = false,
)

@Serializable
internal data class CreatedMedia(val photo: Created)

@Serializable
internal data class Created(val id: Long)

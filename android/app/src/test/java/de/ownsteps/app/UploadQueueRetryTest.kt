package de.ownsteps.app

import de.ownsteps.app.api.ServerClient
import de.ownsteps.app.api.TravelLeg
import de.ownsteps.app.api.TravelMode
import de.ownsteps.app.api.TravelStop
import de.ownsteps.app.data.LegsConverter
import de.ownsteps.app.data.PendingStep
import de.ownsteps.app.data.PendingUpload
import de.ownsteps.app.data.QueueDao
import de.ownsteps.app.data.UploadQueue
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.lang.reflect.Proxy
import java.util.concurrent.TimeUnit

class UploadQueueRetryTest {
    @get:Rule val folder = TemporaryFolder()

    private val now = 10_000_000L

    private fun step(account: String, age: Long) = PendingStep(
        clientUuid = "step-$account", accountId = account, tripId = 1, body = "Hi", placeName = null, lat = null, lon = null,
        occurredAt = 0, publish = true, createdAt = now - age,
    )

    private fun upload(account: String): PendingUpload {
        folder.root.resolve("$account.jpg").writeText("photo")
        return PendingUpload(
            clientUuid = "upload-$account", accountId = account, tripId = 1, stepClientUuid = null, stepId = 9, sortIndex = 0,
            assetId = null, fileName = "$account.jpg", posterName = null, thumbnailName = null, mime = "image/jpeg",
            durationMs = null, caption = null, createdAt = 0,
        )
    }

    /** A queue holding [steps] and [uploads], with nothing waiting out a backoff. */
    private fun queue(steps: List<PendingStep>, uploads: List<PendingUpload> = emptyList(), client: (String) -> ServerClient): UploadQueue {
        val due = uploads.toMutableList()
        val dao = Proxy.newProxyInstance(QueueDao::class.java.classLoader, arrayOf(QueueDao::class.java)) { _, method, arguments ->
            when (method.name) {
                "stepsToCreate" -> steps
                "dueUploads" -> due.toList()
                // Failed or put off: no longer due.
                "update" -> (arguments[0] as? PendingUpload)?.takeIf { it.state != PendingUpload.State.UPLOADING }
                    ?.let { changed -> due.removeAll { it.clientUuid == changed.clientUuid } }
                "nextRetry" -> null
                else -> Unit
            }
        } as QueueDao
        return UploadQueue(dao, folder.root, client, now = { now })
    }

    @Test fun `sends how the travellers got to a step`() = runTest {
        val legs = listOf(TravelLeg(TravelMode.CAR, TravelStop("Airport", 48.35, 11.79)), TravelLeg(TravelMode.FLIGHT))
        // The way it waits in the database.
        with(LegsConverter()) { assertEquals(legs, fromJson(toJson(legs))) }
        MockWebServer().use { server ->
            server.enqueue(MockResponse.Builder().code(503).build())
            server.start()
            queue(listOf(step("a", age = 1_000).copy(legs = legs))) {
                ServerClient(server.url("/"), "osa_secret", OkHttpClient())
            }.process()
            assertTrue(server.takeRequest().body!!.utf8().contains(""""legs":[{"mode":"car","to":{"name":"Airport","lat":48.35,"lon":11.79}},{"mode":"flight"}]"""))
        }
    }

    @Test fun `tries a step again when its server is down`() = runTest {
        MockWebServer().use { server ->
            repeat(3) { server.enqueue(MockResponse.Builder().code(503).build()) }
            server.start()
            val client = ServerClient(server.url("/"), "osa_secret", OkHttpClient())
            // Soon at first, then less and less often, at least hourly.
            assertEquals(now + 30_000, queue(listOf(step("a", age = 1_000))) { client }.process())
            assertEquals(now + 600_000, queue(listOf(step("a", age = 600_000))) { client }.process())
            assertEquals(now + 3_600_000, queue(listOf(step("a", age = 9_000_000))) { client }.process())
        }
    }

    @Test fun `a server that's down doesn't hold up the other accounts`() = runTest {
        MockWebServer().use { down ->
            MockWebServer().use { up ->
                down.enqueue(MockResponse.Builder().code(503).build())
                up.enqueue(MockResponse.Builder().code(201).body(
                    """{"id":5,"tripId":1,"occurredAt":"2027-07-03T18:30:00.000Z","updatedAt":"2027-07-03T18:30:00.000Z"}""",
                ).build())
                up.enqueue(MockResponse.Builder().code(413).build())
                down.start()
                up.start()
                val next = queue(listOf(step("a", age = 2_000), step("b", age = 1_000)), listOf(upload("a"), upload("b"))) { account ->
                    ServerClient((if (account == "a") down else up).url("/"), "osa_secret", OkHttpClient())
                }.process()
                assertEquals(1, down.requestCount)
                assertEquals(listOf("/api/v1/trips/1/steps", "/api/v1/steps/9/media"), List(2) { up.takeRequest(1, TimeUnit.SECONDS)?.url?.encodedPath })
                assertEquals(now + 30_000, next)
            }
        }
    }
}

package de.ownsteps.app

import de.ownsteps.app.api.ServerClient
import de.ownsteps.app.data.PendingStep
import de.ownsteps.app.data.QueueDao
import de.ownsteps.app.data.UploadQueue
import kotlinx.coroutines.test.runTest
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.lang.reflect.Proxy

class UploadQueueRetryTest {
    @get:Rule val folder = TemporaryFolder()

    private val now = 10_000_000L

    private fun step(account: String, age: Long) = PendingStep(
        clientUuid = "step-$account", accountId = account, tripId = 1, body = "Hi", placeName = null, lat = null, lon = null,
        occurredAt = 0, publish = true, createdAt = now - age,
    )

    /** A queue holding only [steps]: no uploads, and nothing waiting out a backoff. */
    private fun queue(steps: List<PendingStep>, client: (String) -> ServerClient): UploadQueue {
        val dao = Proxy.newProxyInstance(QueueDao::class.java.classLoader, arrayOf(QueueDao::class.java)) { _, method, _ ->
            when (method.name) {
                "stepsToCreate" -> steps
                "dueUploads" -> emptyList<Any>()
                "nextRetry" -> null
                else -> Unit
            }
        } as QueueDao
        return UploadQueue(dao, folder.root, client, now = { now })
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
}

package de.ownsteps.app.ui.trip

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.UploadFile
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import de.ownsteps.app.R
import de.ownsteps.app.api.ApiError
import de.ownsteps.app.api.Route
import de.ownsteps.app.api.TripFields
import de.ownsteps.app.data.Account
import de.ownsteps.app.model
import de.ownsteps.app.ui.Dates
import de.ownsteps.app.ui.ErrorText
import de.ownsteps.app.ui.Hint
import de.ownsteps.app.ui.SectionTitle
import de.ownsteps.app.ui.rememberAction
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileNotFoundException

/**
 * The real way on the map ([E22]): the trip's switch and its GPX files.
 * Shows nothing with a server that doesn't know it yet.
 */
@Composable
fun RouteSettings(account: Account, tripId: Long) {
    val context = LocalContext.current
    val model = context.model
    var route by remember { mutableStateOf<Route?>(null) }
    var trimEnds by remember { mutableStateOf(true) }
    /** Files that didn't make it, with the reason. */
    val problems = remember { mutableStateListOf<String>() }
    val action = rememberAction()
    val plain = ListItemDefaults.colors(containerColor = Color.Transparent)

    suspend fun reload() {
        route = model.withClient(account) { it.route(tripId) }
    }
    LaunchedEffect(Unit) { action.run { reload() } }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { files ->
        if (files.isEmpty()) return@rememberLauncherForActivityResult
        problems.clear()
        action.run {
            // One after the other, so a broken file doesn't stop the rest.
            for (uri in files) {
                val name = context.fileName(uri)
                try {
                    val copy = context.copyToCache(uri, name)
                    try {
                        model.withClient(account) { it.uploadTrack(tripId, copy, trimEnds) }
                    } finally {
                        copy.delete()
                    }
                } catch (error: ApiError) {
                    problems += "$name: ${ErrorText.message(context, error)}"
                }
            }
            reload()
        }
    }

    val current = route ?: return
    SectionTitle(stringResource(R.string.route))
    ListItem(
        headlineContent = { Text(stringResource(R.string.show_route)) },
        supportingContent = { Text(stringResource(R.string.show_route_hint)) },
        trailingContent = {
            Switch(current.enabled, { on ->
                action.run {
                    model.withClient(account) { it.updateTrip(tripId, TripFields(showRoute = on)) }
                    reload()
                }
            }, enabled = !action.busy)
        },
        colors = plain,
    )
    if (current.enabled) {
        for (track in current.tracks) {
            ListItem(
                headlineContent = { Text(track.name) },
                supportingContent = { Text(track.startedAt?.let { Dates.medium(it, account.calendar) } ?: stringResource(R.string.track_without_date)) },
                trailingContent = {
                    IconButton(onClick = {
                        action.run {
                            model.withClient(account) { it.deleteTrack(track.id) }
                            reload()
                        }
                    }, enabled = !action.busy) { Icon(Icons.Outlined.Delete, stringResource(R.string.remove)) }
                },
                colors = plain,
            )
        }
        ListItem(
            headlineContent = { Text(stringResource(R.string.trim_ends)) },
            supportingContent = { Text(stringResource(R.string.trim_ends_hint)) },
            trailingContent = { Switch(trimEnds, { trimEnds = it }) },
            colors = plain,
        )
        // Any type: few apps give GPX files their own.
        OutlinedButton(onClick = { picker.launch(arrayOf("*/*")) }, enabled = !action.busy) {
            Icon(Icons.Outlined.UploadFile, null)
            Text(stringResource(R.string.import_gpx))
        }
        Hint(stringResource(R.string.import_gpx_hint))
        Hint(stringResource(R.string.travel_modes_hint))
    }
    if (action.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    (problems + listOfNotNull(action.error)).forEach { Hint(it) }
}

private fun Context.fileName(uri: Uri): String =
    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
        ?: uri.lastPathSegment ?: "track.gpx"

/** Uploads read from a file; what the picker returns may live in another app's cloud. */
private suspend fun Context.copyToCache(uri: Uri, name: String): File = withContext(Dispatchers.IO) {
    val directory = File(cacheDir, "tracks").apply { mkdirs() }
    File(directory, name.replace('/', '_')).also { file ->
        (contentResolver.openInputStream(uri) ?: throw FileNotFoundException(name)).use { input -> file.outputStream().use(input::copyTo) }
    }
}

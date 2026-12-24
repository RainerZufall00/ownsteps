package de.ownsteps.app.ui.trip

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import de.ownsteps.app.R
import de.ownsteps.app.api.Recap
import de.ownsteps.app.api.TravelMode
import de.ownsteps.app.api.TripDetail
import de.ownsteps.app.api.Variant
import de.ownsteps.app.data.Account
import de.ownsteps.app.model
import de.ownsteps.app.ui.Dates
import de.ownsteps.app.ui.FormScreen
import de.ownsteps.app.ui.Hint
import de.ownsteps.app.ui.RemoteImage
import de.ownsteps.app.ui.TripCover
import de.ownsteps.app.ui.compose.label
import de.ownsteps.app.ui.rememberAction
import java.text.NumberFormat
import java.util.Locale

/**
 * The trip in numbers ([E26]), like the recap on the web. Counted by the
 * server each time, so it needs a connection.
 */
@Composable
fun RecapScreen(account: Account, tripId: Long, onClose: () -> Unit) {
    val context = LocalContext.current
    val model = context.model
    var trip by remember { mutableStateOf<TripDetail?>(null) }
    var recap by remember { mutableStateOf<Recap?>(null) }
    val action = rememberAction()

    LaunchedEffect(Unit) {
        trip = model.cache.trip(account.id, tripId)?.value
        action.run { recap = model.withClient(account) { it.recap(tripId) } }
    }

    FormScreen(stringResource(R.string.recap), onClose, back = true, busy = action.busy, error = action.error) {
        val shown = trip ?: return@FormScreen
        TripCover(account, shown.trip, Variant.MEDIUM, Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(24.dp)))
        Column {
            Text(shown.trip.title, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Dates.tripRange(context, shown.trip, account.calendar)?.let { Hint(it) }
        }
        recap?.let { Numbers(account, shown, it) }
    }
}

@Composable
private fun Numbers(account: Account, trip: TripDetail, recap: Recap) {
    if (recap.distance.meters > 0) {
        Column {
            Text(distance(recap.distance.meters), style = MaterialTheme.typography.displayMedium, fontWeight = FontWeight.Bold)
            if (recap.distance.estimated) Hint(stringResource(R.string.recap_estimated))
        }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        recap.days?.let { Tile(R.plurals.days, it) }
        if (recap.countries.isNotEmpty()) Tile(R.plurals.countries, recap.countries.size)
        if (recap.places > 0) Tile(R.plurals.places, recap.places)
        if (recap.photos > 0) Tile(R.plurals.photos, recap.photos)
        if (recap.videos > 0) Tile(R.plurals.videos, recap.videos)
    }
    if (recap.countries.isNotEmpty()) {
        RecapCard(null) {
            for (code in recap.countries) Text("${Recap.flag(code)} ${Locale.Builder().setRegion(code).build().displayCountry}")
        }
    }
    if (recap.showsModes) {
        RecapCard(stringResource(R.string.recap_modes)) {
            val longest = recap.distance.byMode.maxOf { it.meters }.coerceAtLeast(1)
            for (entry in recap.distance.byMode) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    val mode = TravelMode.entries.firstOrNull { it.name.equals(entry.by, ignoreCase = true) }
                    Text(stringResource(if (entry.by == Recap.TRACK) R.string.recap_track else mode.label))
                    Text(distance(entry.meters), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                LinearProgressIndicator({ entry.meters.toFloat() / longest }, Modifier.fillMaxWidth().clearAndSetSemantics {})
            }
        }
    }
    recap.farthest?.let {
        RecapCard(stringResource(R.string.recap_farthest)) {
            Text(stepName(trip, it.stepId), style = MaterialTheme.typography.titleMedium)
            Hint(stringResource(R.string.recap_crow_flies, distance(it.meters)))
        }
    }
    recap.longestLeg?.let {
        RecapCard(stringResource(R.string.recap_longest_leg)) {
            Text("${stepName(trip, it.fromStepId)} → ${stepName(trip, it.stepId)}", style = MaterialTheme.typography.titleMedium)
            Hint(stringResource(R.string.recap_crow_flies, distance(it.meters)))
        }
    }
    recap.favourite?.let { favourite ->
        RecapCard(stringResource(R.string.recap_favourite)) {
            Text(stepName(trip, favourite.stepId), style = MaterialTheme.typography.titleMedium)
            Hint(pluralStringResource(R.plurals.reaction_count, favourite.reactions, favourite.reactions))
            trip.steps.firstOrNull { it.id == favourite.stepId }?.photos?.firstOrNull()?.let {
                RemoteImage(account, it, Variant.MEDIUM, Modifier.fillMaxWidth().height(200.dp).clip(RoundedCornerShape(16.dp)), fallbacks = listOf(Variant.THUMB))
            }
        }
    }
}

@Composable
private fun Tile(text: Int, count: Int) {
    Card {
        Box(Modifier.padding(16.dp, 12.dp)) {
            Text(pluralStringResource(text, count, count), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun RecapCard(title: String?, content: @Composable ColumnScope.() -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            title?.let { Text(it, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            content()
        }
    }
}

@Composable
private fun stepName(trip: TripDetail, stepId: Long): String {
    val index = trip.steps.indexOfFirst { it.id == stepId }
    return trip.steps.getOrNull(index)?.placeName ?: stringResource(R.string.step_n, index + 1)
}

/** "1,284 km"; below ten kilometers with one decimal. */
@Composable
private fun distance(meters: Long): String {
    val kilometers = meters / 1000.0
    val number = NumberFormat.getNumberInstance().apply { maximumFractionDigits = if (kilometers < 10) 1 else 0 }
    return stringResource(R.string.kilometers, number.format(kilometers))
}

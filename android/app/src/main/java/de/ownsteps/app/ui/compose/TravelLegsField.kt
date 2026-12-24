package de.ownsteps.app.ui.compose

import androidx.annotation.StringRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import de.ownsteps.app.R
import de.ownsteps.app.api.TravelLeg
import de.ownsteps.app.api.TravelMode
import de.ownsteps.app.api.TravelStop
import de.ownsteps.app.media.Places
import de.ownsteps.app.ui.Hint
import kotlinx.coroutines.launch

@get:StringRes
internal val TravelMode?.label
    get() = when (this) {
        null -> R.string.travel_mode_none
        TravelMode.CAR -> R.string.travel_mode_car
        TravelMode.BIKE -> R.string.travel_mode_bike
        TravelMode.FOOT -> R.string.travel_mode_foot
        TravelMode.TRAIN -> R.string.travel_mode_train
        TravelMode.SHIP -> R.string.travel_mode_ship
        TravelMode.FLIGHT -> R.string.travel_mode_flight
    }

/** Like the server's MAX_LEGS. */
private const val MAX_LEGS = 10

/**
 * How the travellers got to a step – only offered while the trip shows its
 * real way ([E22]). One means of travel, or several with the places where
 * they changed. No [legs] = not said; [near] is where the map opens.
 */
@Composable
fun TravelLegsField(legs: List<TravelLeg>, near: Pair<Double, Double>?, onChange: (List<TravelLeg>) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val shown = legs.ifEmpty { listOf(TravelLeg()) }
    val latest by rememberUpdatedState(legs)
    /** The leg whose end is being picked; the last one gets a new end. */
    var picking by remember { mutableStateOf<Int?>(null) }

    fun change(new: List<TravelLeg>) = onChange(if (new.singleOrNull()?.mode == null && new.size == 1) emptyList() else new)
    fun replace(index: Int, leg: TravelLeg) = change(shown.toMutableList().also { it[index] = leg })

    fun picked(index: Int, stop: TravelStop) {
        val ended = shown.toMutableList().also { it[index] = it[index].copy(to = stop) }
        change(if (index == shown.lastIndex) ended + TravelLeg() else ended)
        if (stop.name.isEmpty()) scope.launch {
            val name = Places.name(context, stop.lat, stop.lon) ?: return@launch
            onChange(latest.map { if (it.to == stop) it.copy(to = stop.copy(name = name)) else it })
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        shown.forEachIndexed { index, leg ->
            ModeField(stringResource(if (index == 0) R.string.travel_mode else R.string.travel_mode_next), leg.mode) { replace(index, leg.copy(mode = it)) }
            leg.to?.let { stop ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Place, null, Modifier.padding(horizontal = 12.dp), tint = MaterialTheme.colorScheme.primary)
                    Column(Modifier.weight(1f).clickable { picking = index }.padding(vertical = 4.dp)) {
                        Text(stringResource(R.string.travel_stop), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(stop.name.ifEmpty { "%.4f, %.4f".format(stop.lat, stop.lon) })
                    }
                    IconButton(onClick = {
                        // This leg then runs on to where the next one ended.
                        change(shown.take(index) + leg.copy(to = shown[index + 1].to) + shown.drop(index + 2))
                    }) { Icon(Icons.Outlined.Close, stringResource(R.string.travel_stop_remove)) }
                }
            }
        }
        if (shown.size < MAX_LEGS) TextButton(onClick = { picking = shown.lastIndex }) {
            Icon(Icons.Filled.Add, null, Modifier.padding(end = 8.dp))
            Text(stringResource(R.string.travel_stop_add))
        }
        Hint(stringResource(R.string.travel_mode_hint))
    }

    picking?.let { index ->
        val from = shown.getOrNull(index)?.to ?: shown.getOrNull(index - 1)?.to
        LocationPickerDialog(from?.let { it.lat to it.lon } ?: near, onDismiss = { picking = null }) { lat, lon, name ->
            picked(index, TravelStop(name.orEmpty(), lat, lon))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ModeField(label: String, mode: TravelMode?, onChange: (TravelMode?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { open = it }) {
        OutlinedTextField(
            stringResource(mode.label), {}, Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
            readOnly = true, label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
        )
        ExposedDropdownMenu(open, { open = false }) {
            for (choice in listOf(null) + TravelMode.entries) {
                DropdownMenuItem({ Text(stringResource(choice.label)) }, { onChange(choice); open = false })
            }
        }
    }
}

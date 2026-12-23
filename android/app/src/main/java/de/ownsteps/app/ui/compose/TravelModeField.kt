package de.ownsteps.app.ui.compose

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import de.ownsteps.app.R
import de.ownsteps.app.api.TravelMode
import de.ownsteps.app.ui.Hint

@get:StringRes
private val TravelMode?.label
    get() = when (this) {
        null -> R.string.travel_mode_none
        TravelMode.CAR -> R.string.travel_mode_car
        TravelMode.BIKE -> R.string.travel_mode_bike
        TravelMode.FOOT -> R.string.travel_mode_foot
        TravelMode.TRAIN -> R.string.travel_mode_train
        TravelMode.SHIP -> R.string.travel_mode_ship
        TravelMode.FLIGHT -> R.string.travel_mode_flight
    }

/** How the travellers got to a step – only offered while the trip shows its real way ([E22]). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TravelModeField(mode: TravelMode?, onChange: (TravelMode?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(open, { open = it }) {
        OutlinedTextField(
            stringResource(mode.label), {}, Modifier.fillMaxWidth().menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable),
            readOnly = true, label = { Text(stringResource(R.string.travel_mode)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(open) },
        )
        ExposedDropdownMenu(open, { open = false }) {
            for (choice in listOf(null) + TravelMode.entries) {
                DropdownMenuItem({ Text(stringResource(choice.label)) }, { onChange(choice); open = false })
            }
        }
    }
    Hint(stringResource(R.string.travel_mode_hint))
}

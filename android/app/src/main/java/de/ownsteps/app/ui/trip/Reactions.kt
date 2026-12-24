package de.ownsteps.app.ui.trip

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import de.ownsteps.app.R
import de.ownsteps.app.api.Reaction
import de.ownsteps.app.api.TripFields
import de.ownsteps.app.api.TripReactions
import de.ownsteps.app.data.Account
import de.ownsteps.app.model
import de.ownsteps.app.ui.Hint
import de.ownsteps.app.ui.SectionTitle
import de.ownsteps.app.ui.rememberAction

private val Reaction.label: String
    @Composable get() = stringResource(
        when (this) {
            Reaction.HEART -> R.string.reaction_heart
            Reaction.THUMBS_UP -> R.string.reaction_thumbs_up
            Reaction.LAUGH -> R.string.reaction_laugh
            Reaction.WOW -> R.string.reaction_wow
        },
    )

/** The four reactions to a step, one tap each, on a story's glass ([E23]). */
@Composable
fun ReactionBar(reactions: TripReactions.OfStep, onReact: (Reaction) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (reaction in Reaction.entries) {
            val count = reactions.count(reaction)
            val mine = reactions.mine == reaction
            val label = reaction.label
            Surface(
                checked = mine,
                onCheckedChange = { onReact(reaction) },
                shape = CircleShape,
                color = Color.White.copy(alpha = if (mine) 0.35f else 0.15f),
                contentColor = Color.White,
                border = BorderStroke(1.dp, Color.White.copy(alpha = if (mine) 1f else 0.2f)),
                modifier = Modifier.semantics { contentDescription = if (count > 0) "$label, $count" else label },
            ) {
                Row(
                    Modifier.padding(horizontal = 12.dp, vertical = 8.dp).clearAndSetSemantics {},
                    horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(reaction.emoji, style = MaterialTheme.typography.titleMedium)
                    if (count > 0) Text("$count", style = MaterialTheme.typography.labelLarge)
                }
            }
        }
    }
}

/** Who reacted – the server only tells authors. */
@Composable
fun ReactionPeople(people: List<TripReactions.Person>, modifier: Modifier = Modifier) {
    val groups = Reaction.entries.mapNotNull { reaction ->
        val some = people.filter { it.reaction == reaction }
        val names = some.mapNotNull { it.name }
        val visitors = some.size - names.size
        val all = names + if (visitors > 0) listOf(pluralStringResource(R.plurals.visitors, visitors, visitors)) else emptyList()
        if (all.isEmpty()) null else "${reaction.emoji} ${all.joinToString()}"
    }
    if (groups.isNotEmpty()) {
        Text(groups.joinToString("   "), modifier, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/** The trip's switch for reactions. Shows nothing with a server that doesn't know them yet. */
@Composable
fun ReactionSettings(account: Account, tripId: Long) {
    val model = LocalContext.current.model
    var reactions by remember { mutableStateOf<TripReactions?>(null) }
    val action = rememberAction()

    suspend fun reload() {
        reactions = model.withClient(account) { it.reactions(tripId) }
    }
    LaunchedEffect(Unit) { action.run { reload() } }

    val current = reactions ?: return
    SectionTitle(stringResource(R.string.reactions))
    ListItem(
        headlineContent = { Text(stringResource(R.string.allow_reactions)) },
        supportingContent = { Text(stringResource(R.string.allow_reactions_hint)) },
        trailingContent = {
            Switch(current.enabled, { on ->
                action.run {
                    model.withClient(account) { it.updateTrip(tripId, TripFields(showReactions = on)) }
                    reload()
                }
            }, enabled = !action.busy)
        },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
    )
    action.error?.let { Hint(it) }
}

package de.ownsteps.app.ui.compose

import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DragHandle
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import de.ownsteps.app.R

/**
 * Rows that trade places while one is dragged by its handle, which [row] puts
 * where it belongs. Screen readers get "move up" and "move down" on it. The
 * page doesn't scroll along – a long way takes two drags.
 */
@Composable
fun <T> SortableRows(items: List<T>, id: (T) -> Long, onMove: (from: Int, to: Int) -> Unit, row: @Composable (T, handle: @Composable () -> Unit) -> Unit) {
    val gap = 12.dp
    val gapPx = with(LocalDensity.current) { gap.toPx() }
    val heights = remember { mutableStateMapOf<Long, Int>() }
    var dragged by remember { mutableStateOf<Long?>(null) }
    var offset by remember { mutableFloatStateOf(0f) }
    val current by rememberUpdatedState(items)
    val move by rememberUpdatedState(onMove)

    fun dragBy(amount: Float) {
        val from = current.indexOfFirst { id(it) == dragged }
        if (from < 0) return
        offset += amount
        val to = if (offset > 0) from + 1 else from - 1
        // Past the neighbor's middle, the two change places; the row stays under the finger.
        val step = (heights[current.getOrNull(to)?.let(id) ?: return] ?: return) + gapPx
        if (offset > step / 2) {
            move(from, to)
            offset -= step
        } else if (offset < -step / 2) {
            move(from, to)
            offset += step
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(gap)) {
        items.forEachIndexed { index, item ->
            val itemId = id(item)
            key(itemId) {
                val isDragged = dragged == itemId
                Box(
                    Modifier.zIndex(if (isDragged) 1f else 0f)
                        .graphicsLayer { translationY = if (isDragged) offset else 0f }
                        .onSizeChanged { heights[itemId] = it.height },
                ) {
                    row(item) {
                        if (items.size > 1) {
                            val label = stringResource(R.string.sort_photo, index + 1, items.size)
                            val up = stringResource(R.string.move_up)
                            val down = stringResource(R.string.move_down)
                            Box(
                                Modifier.size(48.dp)
                                    .semantics {
                                        contentDescription = label
                                        customActions = listOfNotNull(
                                            CustomAccessibilityAction(up) { move(index, index - 1); true }.takeIf { index > 0 },
                                            CustomAccessibilityAction(down) { move(index, index + 1); true }.takeIf { index < items.lastIndex },
                                        )
                                    }
                                    .pointerInput(itemId) {
                                        detectVerticalDragGestures(
                                            onDragStart = { dragged = itemId; offset = 0f },
                                            onDragEnd = { dragged = null },
                                            onDragCancel = { dragged = null },
                                        ) { change, amount ->
                                            change.consume()
                                            dragBy(amount)
                                        }
                                    },
                                contentAlignment = Alignment.Center,
                            ) { Icon(Icons.Filled.DragHandle, null, tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                    }
                }
            }
        }
    }
}

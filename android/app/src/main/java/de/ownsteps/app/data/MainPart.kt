package de.ownsteps.app.data

import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** Shorter jumps never count: a place this close to home is part of the trip. */
private const val MIN_JUMP_KM = 200.0

/**
 * The part of the route the map opens on, as indices into [places] (latitude
 * to longitude): without the way there and back. A photo at the airport at
 * home would otherwise zoom a trip through Australia out to half the world.
 *
 * Steps at the start or the end are left out if they are all further from
 * the rest than the rest is wide, and the rest is most of the trip. As few
 * as possible are left out; far-off places in the middle stay. Same rule as
 * on the web (`src/lib/main-part.ts`), see [E21].
 */
fun mainPart(places: List<Pair<Double, Double>>): IntRange {
    var part = places.indices
    // widths[i]: the greatest distance within `length` places from place i on.
    var widths = DoubleArray(places.size)
    for (length in 2 until places.size) {
        widths = DoubleArray(places.size - length + 1) { max(max(widths[it], widths[it + 1]), km(places[it], places[it + length - 1])) }
        if (length <= places.size / 2) continue
        for (start in widths.indices) {
            val rest = start until start + length
            val far = max(widths[start], MIN_JUMP_KM)
            // Quick to check, and almost never the case.
            if (start > 0 && km(places[start - 1], places[start]) <= far) continue
            if (rest.last < places.lastIndex && km(places[rest.last], places[rest.last + 1]) <= far) continue
            if ((places.indices - rest).all { left -> rest.all { km(places[left], places[it]) > far } }) part = rest
        }
    }
    return part
}

/** Great-circle distance. */
private fun km(a: Pair<Double, Double>, b: Pair<Double, Double>): Double {
    val h = sin(Math.toRadians(b.first - a.first) / 2).pow(2) +
        cos(Math.toRadians(a.first)) * cos(Math.toRadians(b.first)) * sin(Math.toRadians(b.second - a.second) / 2).pow(2)
    return 12_742 * asin(min(1.0, sqrt(h)))
}

package de.ownsteps.app

import de.ownsteps.app.data.mainPart
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same trips as in the web's `tests/main-part.test.ts`. */
class MainPartTest {
    private val places = mapOf(
        "FRA" to (50.0 to 8.6), "MUC" to (48.1 to 11.6), "DXB" to (25.2 to 55.3),
        "SYD" to (-33.9 to 151.2), "MEL" to (-37.8 to 145.0), "CNS" to (-16.9 to 145.8), "PER" to (-31.9 to 115.9),
        "BKK" to (13.7 to 100.5), "HKT" to (7.9 to 98.3), "SIN" to (1.35 to 103.8),
        "VRN" to (45.4 to 11.0), "ROM" to (41.9 to 12.5), "NAP" to (40.9 to 14.3),
        "SUV" to (-18.1 to 178.4), "TVU" to (-16.7 to -179.9), "APW" to (-13.8 to -171.8),
    )

    private fun shown(route: String): String {
        val names = route.split(" ").filter { it.isNotEmpty() }
        return names.slice(mainPart(names.map(places::getValue))).joinToString(" ")
    }

    @Test fun `leaves out the way there and back`() {
        assertEquals("SYD MEL CNS PER", shown("FRA SYD MEL CNS PER"))
        assertEquals("SYD MEL CNS PER", shown("FRA SYD MEL CNS PER FRA"))
        assertEquals("SYD MEL CNS", shown("FRA DXB SYD MEL CNS"))
        assertEquals("BKK HKT SYD MEL CNS", shown("FRA BKK HKT SYD MEL CNS FRA"))
        assertEquals("SUV TVU APW", shown("FRA SUV TVU APW"))
    }

    @Test fun `keeps everything else`() {
        for (route in listOf("MUC VRN ROM NAP", "SYD MEL SIN CNS PER", "FRA MUC SYD MEL", "FRA SYD", "SYD SYD SYD", "SYD", "")) {
            assertEquals(route, shown(route))
        }
    }
}

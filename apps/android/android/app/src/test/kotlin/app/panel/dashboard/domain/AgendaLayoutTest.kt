package app.panel.dashboard.domain

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class AgendaLayoutTest {
    private fun layout(vararg spans: Pair<Int, Int>) = lanes(spans.map { Span(it.first, it.second) })

    @Test
    fun `blocks that only touch keep the full width`() =
        assertEquals(listOf(Lane(0, 1), Lane(0, 1)), layout(480 to 540, 540 to 600))

    @Test
    fun `overlapping blocks share the width and reuse a free column`() =
        assertEquals(listOf(Lane(0, 2), Lane(1, 2), Lane(1, 2)), layout(480 to 600, 480 to 540, 540 to 600))

    @Test
    fun `the order of the list does not matter`() =
        assertEquals(listOf(Lane(1, 2), Lane(0, 2), Lane(0, 1)), layout(500 to 560, 480 to 540, 700 to 760))

    @Test
    fun `a week starts on Monday and other views today`() {
        val sunday = LocalDate.of(2026, 12, 27)
        assertEquals(LocalDate.of(2026, 12, 21), AgendaPeriods(7, sunday).of(AgendaPeriods.CENTER).first())
        val three = AgendaPeriods(3, sunday)
        assertEquals(sunday, three.of(AgendaPeriods.CENTER).first())
        assertEquals(AgendaPeriods.CENTER - 1, three.pageOf(LocalDate.of(2026, 12, 26)))
        assertEquals(AgendaPeriods.CENTER + 1, three.pageOf(LocalDate.of(2026, 12, 30)))
    }
}

package team.sopa.boar.engine.answer

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import team.sopa.boar.engine.rag.Chunk
import team.sopa.boar.engine.rag.RagPure

/** Sources = My files with Deep Research on: files-only sub-answers and write-up, the fixed line when nothing is found. */
class DeepResearchFilesOnlyTest {
    private class Recorder(val replies: (String, String) -> String) : StageGenerator {
        val calls = ArrayList<Pair<String, String>>()
        override suspend fun generate(system: String, user: String, nPredict: Int, temperature: Float, timeoutMs: Long?, onToken: ((String) -> Unit)?): GenResult {
            calls += system to user
            val text = replies(system, user)
            onToken?.invoke(text)
            return GenResult(text)
        }
    }

    private val split = "What did the oil change cost?\nWhat was the mileage at the oil change?"
    private val oil = Chunk("c1", "d1", "Oil change", "Oil change at 45,200 km on 12 March cost 89 euros.")

    @Test fun `nothing found in the files gives the fixed line without a sub-answer or a write-up`() = runBlocking {
        val gen = Recorder { system, _ -> if (system.startsWith("You plan")) split else "Paris is the capital of France." }
        val streamed = StringBuilder()
        val line = "Não encontrei isso nos seus arquivos."
        val r = DeepResearch(gen, { _, _ -> emptyList() }, { null })
            .run("What is the capital of France?", null, null, 256, onToken = { streamed.append(it) }, filesOnly = true, notFoundText = line)
        assertTrue(r.notFound)
        assertEquals(line, r.answer)
        assertEquals(line, streamed.toString())
        assertTrue(r.citations.isEmpty())
        // Only the split ran: no sub-answer, no write-up.
        assertEquals(1, gen.calls.size)
        assertTrue(gen.calls[0].first.startsWith("You plan"))
    }

    @Test fun `the write-up and the sub-answers carry the files-only instruction`() = runBlocking {
        val gen = Recorder { system, _ -> if (system.startsWith("You plan")) split else "It cost 89 euros [1]." }
        val r = DeepResearch(gen, { q, _ -> if (q.contains("oil", true)) listOf(oil) else emptyList() }, { null })
            .run("What did the oil change cost and at what mileage?", null, null, 256, filesOnly = true)
        assertFalse(r.notFound)
        assertEquals(listOf(oil.chunkId), r.citations.map { it.chunkId })
        val subAnswers = gen.calls.drop(1).dropLast(1)
        assertEquals(2, subAnswers.size)
        assertTrue(subAnswers.all { it.first.contains(RagPure.FILES_ONLY_INSTRUCTION) })
        val writeUp = gen.calls.last().first
        assertTrue(writeUp.contains("only from the user's own files"))
        assertTrue(writeUp.contains("say exactly: ${PersonalFiles.NOT_FOUND}"))
    }

    @Test fun `a sub-question with nothing in the files gets no model pass`() = runBlocking {
        val gen = Recorder { system, _ -> if (system.startsWith("You plan")) "What did the oil change cost?\nWho won the 1998 World Cup?" else "It cost 89 euros [1]." }
        DeepResearch(gen, { q, _ -> if (q.contains("oil", true)) listOf(oil) else emptyList() }, { null })
            .run("What did the oil change cost, and who won the 1998 World Cup?", null, null, 256, filesOnly = true)
        // split + one sub-answer + write-up
        assertEquals(3, gen.calls.size)
        assertTrue(gen.calls.last().second.contains(DeepResearch.NOTHING_IN_FILES))
    }

    @Test fun `a hedge before a cited answer is dropped from the write-up`() = runBlocking {
        val gen = Recorder { system, _ -> when {
            system.startsWith("You plan") -> split
            system.contains("synthesizing") -> "${PersonalFiles.NOT_FOUND} However, the oil change cost 89 euros at 45,200 km [1]."
            else -> "It cost 89 euros [1]."
        } }
        val r = DeepResearch(gen, { _, _ -> listOf(oil) }, { null }).run("What did the oil change cost?", null, null, 256, filesOnly = true)
        assertEquals("The oil change cost 89 euros at 45,200 km [1].", r.answer)
    }

    @Test fun `without My files nothing changes`() = runBlocking {
        val gen = Recorder { system, _ -> if (system.startsWith("You plan")) split else "Paris [1]." }
        val r = DeepResearch(gen, { _, _ -> emptyList() }, { null }).run("What is the capital of France?", null, null, 256)
        assertFalse(r.notFound)
        assertEquals(4, gen.calls.size)
        assertTrue(gen.calls.none { it.first.contains(RagPure.FILES_ONLY_INSTRUCTION) })
    }
}

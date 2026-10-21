package team.sopa.boar.engine.rag

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.float
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/**
 * QA replay (local, not upstream): DOCS-RECALL probes against the user files with the app's own lexical query, term
 * coverage and relevance gate, on bge-small embeddings computed by llama-embedding from the same llama.cpp.
 * Input: $DOCS_REPLAY_DIR/{inputs.json, emb.json}. Prints one row per (query, file); skipped without the env var.
 */
class DocsRecallReplayTest {
    @Test fun replay() {
        val dir = System.getenv("DOCS_REPLAY_DIR")?.let(::File)
        assumeTrue(dir != null && dir.isDirectory)
        val inputs = Json.parseToJsonElement(File(dir, "inputs.json").readText()).jsonObject
        val queries = inputs["queries"]!!.jsonObject.map { (k, v) -> k to v.jsonPrimitive.content }
        val docs = inputs["docs"]!!.jsonArray.map { it.jsonObject }.map { Triple(it["id"]!!.jsonPrimitive.content, it["title"]!!.jsonPrimitive.content, it["body"]!!.jsonPrimitive.content) }
        val emb = Json.parseToJsonElement(File(dir, "emb.json").readText()).jsonObject["data"]!!.jsonArray
            .map { e -> e.jsonObject["embedding"]!!.jsonArray.map { it.jsonPrimitive.float }.toFloatArray() }
        val out = StringBuilder("query\tfile\tcosine\tsemantic>=0.55\tgate>=0.7\tterms\tmatched\trequired\tlexicalPass\n")
        queries.forEachIndexed { qi, (qid, q) ->
            val lq = RagPure.buildLexicalQuery(q)
            docs.forEachIndexed { di, (id, title, body) ->
                val cos = RagPure.cosine(emb[qi], emb[queries.size + di])
                val matched = lq?.let { RagPure.countMatchedTerms("$title $body", it.terms) } ?: 0
                val required = lq?.let { RagPure.requiredTermMatches(it.terms.size) } ?: 0
                out.append("$qid\t$id\t${"%.3f".format(cos)}\t${cos >= RagPure.MIN_SEMANTIC_SIMILARITY}\t${cos >= RagPure.ANSWER_MIN_SIMILARITY}\t" +
                    "${lq?.terms?.joinToString("|") { it.forms.joinToString("/") }}\t$matched\t$required\t${lq != null && matched >= required}\n")
            }
        }
        File(dir, "replay.tsv").writeText(out.toString())
        // The fix: what RagPure.personalRescue keeps for each question, from the user files' best two by similarity.
        val rescue = StringBuilder("query\tpersonal\trescued\n")
        queries.forEachIndexed { qi, (qid, q) ->
            val cands = docs.mapIndexed { di, (id, title, body) -> val c = RagPure.cosine(emb[qi], emb[queries.size + di]); Chunk(id, id, title, body, score = c, similarity = c) }
                .sortedByDescending { it.score }.take(RagPure.PERSONAL_MAX_CHUNKS)
            rescue.append("$qid\t${RagPure.isPersonal(q)}\t${RagPure.personalRescue(q, cands).joinToString("|") { it.chunkId }}\n")
        }
        File(dir, "rescue.tsv").writeText(rescue.toString())
    }
}

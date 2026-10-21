package team.sopa.boar

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import team.sopa.boar.app.BoarServices
import team.sopa.boar.documents.DocumentsViewModel
import team.sopa.boar.ui.I18n
import java.io.File

/**
 * Knowledge screen, "My Documents" (F-KNOW-4/6/8/9/10/11/13/14): files are staged in the cache folder and imported through
 * [DocumentsViewModel.import] (the system file picker can't be driven), then the screen is used like a person would:
 * the collection card, the switch, the export file, and Remove with its confirmation. Needs the embedding model, no PIN.
 */
@RunWith(AndroidJUnit4::class)
class DocumentsDeviceTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val app = ctx.applicationContext as Application
    private fun t(key: String, vararg args: Pair<String, Any?>) = I18n.t(ctx, key, *args)
    private val opened = mutableListOf<ActivityScenario<*>>()
    private val dir = File(ctx.cacheDir, "qa-docs").apply { deleteRecursively(); mkdirs() }
    private val stamp = System.currentTimeMillis() % 1_000_000
    private val collection = "QA Docs $stamp"

    @Before fun needsATestInstall() {
        val services = BoarServices.get(ctx)
        assumeTrue("only on the throwaway devtest install", ctx.packageName.endsWith(".devtest"))
        assumeTrue("needs the embedding model and no PIN", services.installed(team.sopa.boar.engine.models.AssetKind.EMBEDDING).isNotEmpty() && !services.pinLock.isSet)
    }

    @After fun cleanUp() {
        opened.forEach { runCatching { it.close() } }
        val kb = BoarServices.get(ctx).knowledgeBase
        kb.collections().filter { it.name.startsWith("QA Docs") }.forEach { runCatching { kb.deleteCollection(it.id) } }
        dir.deleteRecursively()
        File(ctx.cacheDir, "exports").deleteRecursively()
    }

    private fun file(name: String, text: String): Uri = Uri.fromFile(File(dir, name).apply { writeText(text) })

    /** Imports through the screen's own view model and waits for it to finish. */
    private fun import(vm: DocumentsViewModel, name: String, vararg uris: Uri) {
        vm.import(uris.toList(), name)
        val end = System.currentTimeMillis() + 180_000
        while (vm.state.value.stage != null) {
            check(System.currentTimeMillis() < end) { "import still running after 180 s" }
            Thread.sleep(250)
        }
    }

    private fun threeFiles() = arrayOf(
        file("notes.md", "# Field notes\nThe QA marker for notes is zebra-quartz-" + stamp + "."),
        file("plan.txt", "Plan for the week: test the knowledge screen on the phone, then export the collection."),
        // 2,600 characters: two chunks (2,000 + overlap).
        file("long.md", "# Long file\n" + "The long file repeats one sentence so that it needs more than one chunk. ".repeat(36)),
    )

    @Test fun importedDocumentsShowToggleExportAndRemoveWithConfirmation() {
        val services = BoarServices.get(ctx)
        val kb = services.knowledgeBase
        val vm = DocumentsViewModel(app)
        import(vm, collection, *threeFiles())
        assertNull("import failed: ${vm.state.value.error}", vm.state.value.error)
        val col = kb.collections().firstOrNull { it.name == collection }
        assertNotNull("collection not created", col)
        col!!
        assertEquals(3L, col.docCount)
        assertEquals("notes.md + plan.txt + long.md (2 chunks)", 4L, col.chunkCount)
        assertTrue(col.active)
        assertEquals("notes.md, plan.txt, long.md", col.sourceFilename)

        // The screen: the collection card with its counts and file names, and the topic packs under it (F-KNOW-9, F-KNOW-14).
        val scenario = ActivityScenario.launch(MainActivity::class.java).also { opened += it }
        compose.openFromDrawer(t("nav.knowledge"))
        compose.waitForText(collection)
        val counts = t("personalDocumentsManager.docCount", "count" to 3L) + " · " + t("personalDocumentsManager.chunkCount", "count" to 4L)
        assertTrue("'$counts' not shown", compose.shows(counts))
        assertTrue(compose.shows("notes.md, plan.txt, long.md"))
        assertTrue(compose.shows(t("flows.knowledge.topicPacksTitle")))

        // Switch off and on (F-KNOW-10): the knowledge base follows. The newest collection is the first card.
        val switchNode = compose.onAllNodes(isToggleable())[0]
        switchNode.performSemanticsAction(SemanticsActions.OnClick); compose.waitForIdle()
        assertFalse("switch off did not reach the knowledge base", kb.collections().first { it.id == col.id }.active)
        compose.onAllNodes(isToggleable())[0].performSemanticsAction(SemanticsActions.OnClick); compose.waitForIdle()
        assertTrue("switch on did not reach the knowledge base", kb.collections().first { it.id == col.id }.active)

        // Export (F-KNOW-11): the file the share sheet is handed. The button itself opens the system chooser, which the
        // test must not leave BOAR for, so the intent is built through the view model.
        val chooser = runBlocking { vm.exportIntent(kb.collections().first { it.id == col.id }) }
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        val exported = File(ctx.cacheDir, "exports").walkTopDown().filter { it.isFile && it.extension == "json" }.maxByOrNull { it.lastModified() }
        assertNotNull("no export file written", exported)
        assertEquals("qa-docs-$stamp.json", exported!!.name)
        val docs = JSONArray(exported.readText())
        assertEquals("one entry per passage", 4, docs.length())
        assertTrue(exported.readText().contains("zebra-quartz-$stamp"))
        assertTrue((0 until docs.length()).any { docs.getJSONObject(it).getString("title").startsWith("long (part 1/2)") })

        // Remove (F-KNOW-13): cancel keeps it, confirm deletes it.
        compose.pressUnder(collection, "🗑️ " + t("common.remove"))
        compose.waitForText(t("personalDocumentsManager.removeConfirmTitle"))
        assertTrue("the message names the collection", compose.shows(collection, substring = true))
        compose.press(t("common.cancel"))
        compose.waitForTextGone(t("personalDocumentsManager.removeConfirmTitle"))
        assertTrue("cancel removed the collection", kb.collections().any { it.id == col.id })
        compose.pressUnder(collection, "🗑️ " + t("common.remove"))
        compose.waitForText(t("personalDocumentsManager.removeConfirmTitle"))
        compose.press(t("common.remove"))
        compose.waitUntil(30_000) { kb.collections().none { it.id == col.id } }
        compose.waitForTextGone(collection)
        assertTrue("its passages go with the collection", kb.collectionDocs(col.id).isEmpty())
    }

    @Test fun anEmptyNameIsRefusedBeforeTheFilePickerOpens() {
        val scenario = ActivityScenario.launch(MainActivity::class.java).also { opened += it }
        compose.openFromDrawer(t("nav.knowledge"))
        compose.waitForText(t("personalDocumentsManager.pickButton"))
        compose.press(t("personalDocumentsManager.pickButton"))
        compose.waitForText(t("personalDocumentsManager.nameRequiredTitle"))
        assertTrue(compose.shows(t("personalDocumentsManager.nameRequiredMessage")))
        compose.press(t("native.common.ok"))
        compose.waitForTextGone(t("personalDocumentsManager.nameRequiredTitle"))
        assertTrue("still on the Knowledge screen", compose.shows(t("personalDocumentsManager.pickButton")))
        // Back returns to the chat.
        compose.press("‹ " + t("common.back"))
        compose.waitForChat()
    }

    @Test fun anUnreadableFileGivesAPlainErrorAndLeavesNoCollection() {
        val kb = BoarServices.get(ctx).knowledgeBase
        val before = kb.collections().size
        val vm = DocumentsViewModel(app)
        import(vm, collection, Uri.fromFile(File(dir, "does-not-exist.md")))
        assertEquals(t("native.documents.failed"), vm.state.value.error)
        assertEquals("a failed import leaves nothing behind", before, kb.collections().size)
        // Nothing picked: no-op, no state change.
        vm.import(emptyList(), collection)
        assertNull(vm.state.value.stage)

        // The error shows on the screen when the same view model is the screen's.
        val scenario = ActivityScenario.launch(MainActivity::class.java).also { opened += it }
        compose.openFromDrawer(t("nav.knowledge"))
        compose.waitForText(t("personalDocumentsManager.pickButton"))
        if (before == 0) assertTrue(compose.shows(t("personalDocumentsManager.empty")))
    }

    @Test fun aJsonDocumentListAndACsvImportAsOneCollection() {
        val kb = BoarServices.get(ctx).knowledgeBase
        val vm = DocumentsViewModel(app)
        import(vm, collection,
            file("docs.json", """[{"title":"First","body":"alpha beta"},{"title":"Second","source":"s.txt","body":"gamma delta"}]"""),
            file("table.csv", "name,qty\nbolt,4\nnut,9\n"))
        assertNull(vm.state.value.error)
        val col = kb.collections().first { it.name == collection }
        assertEquals("two JSON documents + one CSV", 3L, col.docCount)
        assertEquals(3L, col.chunkCount)
        vm.setActive(col.id, false)
        assertFalse(kb.collections().first { it.id == col.id }.active)
        vm.setActive(col.id, true)
        vm.remove(col.id)
        val end = System.currentTimeMillis() + 15_000
        while (kb.collections().any { it.id == col.id } && System.currentTimeMillis() < end) Thread.sleep(200)
        assertTrue(kb.collections().none { it.id == col.id })
    }
}

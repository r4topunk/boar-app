package team.sopa.boar

import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.semantics.SemanticsActions
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import team.sopa.boar.app.BoarServices
import team.sopa.boar.engine.models.AssetKind
import team.sopa.boar.engine.models.AssetStore
import team.sopa.boar.engine.models.CatalogAsset
import team.sopa.boar.engine.settings.AppSettings
import team.sopa.boar.ui.I18n
import java.io.File

/**
 * Model Catalog (F-MODELS-*) and the Hugging Face browser (F-HF-*), opened from the drawer in the real MainActivity.
 * Installed-but-not-active models are made cheaply: 1 KB stand-in "models" listed as added from Hugging Face. They are
 * removed in every case; the active model and the embedding model are never touched.
 */
@RunWith(AndroidJUnit4::class)
class ModelCatalogDeviceTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private fun t(key: String, vararg args: Pair<String, Any?>) = I18n.t(ctx, key, *args)
    private val services get() = BoarServices.get(ctx)
    private val opened = mutableListOf<ActivityScenario<*>>()
    private val filesDir get() = ctx.filesDir

    private var wasSort: String? = null
    private var wasFilter: String? = null
    private val fakes = mutableListOf<CatalogAsset>()

    @Before fun needsATestInstall() {
        assumeTrue("only on the throwaway devtest install", ctx.packageName.endsWith(".devtest"))
        assumeTrue("needs an active model and no PIN", services.activeModel() != null && !services.pinLock.isSet)
        wasSort = services.settings.modelSort
        wasFilter = services.settings.modelFilter
        services.settings.modelSort = null
        services.settings.modelFilter = null
    }

    @After fun cleanUp() {
        opened.forEach { runCatching { it.close() } }
        val ids = fakes.map { it.id }
        fakes.forEach { runCatching { File(filesDir, it.filename).delete() }; runCatching { services.removeDiscovered(it.id) } }
        // Anything the Hugging Face test added to the list (never downloaded).
        services.discovered().filter { !File(filesDir, it.filename).isFile && it.id !in ids }.forEach { runCatching { services.removeDiscovered(it.id) } }
        services.settings.modelSort = wasSort
        services.settings.modelFilter = wasFilter
    }

    /** A 1 KB file standing in for a downloaded model (the catalog only checks the size), listed as "added by you". */
    private fun fake(name: String, lastUsed: Long?, added: Long): CatalogAsset {
        val a = CatalogAsset(
            id = "hf-qa-$name", kind = AssetKind.LLM, label = "QA stand-in $name", filename = "models/hf-qa-$name.gguf", sizeBytes = 1024, sha256 = "",
            sourceUrl = "https://huggingface.co/qa/$name/resolve/main/$name.gguf", license = "test", description = "QA stand-in, not a model", required = false,
        )
        File(filesDir, a.filename).apply { parentFile?.mkdirs(); writeBytes(ByteArray(1024)) }
        services.addDiscovered(a)
        fakes += a
        services.settings.stampModel(AppSettings.MODEL_ADDED, a.id, added)
        if (lastUsed != null) services.settings.stampModel(AppSettings.MODEL_LAST_USED, a.id, lastUsed)
        return a
    }

    private fun openCatalog() {
        ActivityScenario.launch(MainActivity::class.java).also { opened += it }
        compose.openFromDrawer(t("modelCatalogScreen.title"))
        compose.waitForText(t("modelCatalogScreen.subtitle"))
    }

    @Test fun sortAndFilterChipsReorderAndNarrowTheCards() {
        val active = services.activeModel()!!
        val usedAt = services.settings.modelTimes(AppSettings.MODEL_LAST_USED)[active.id] ?: System.currentTimeMillis()
        // Three models on the phone with three different orders: active first (Smart), last used, recently added.
        val f = fake("f", lastUsed = usedAt + 10_000_000, added = 1_000_000_000_000L)
        val g = fake("g", lastUsed = usedAt - 10_000_000, added = System.currentTimeMillis())
        openCatalog()
        compose.waitForText(f.shortName)
        val labels = arrayOf(active.label, f.shortName, g.shortName)

        // Smart: the active model first, then the phone's models by last use (F before G).
        assertEquals(listOf(active.label, f.shortName, g.shortName), compose.orderOf(*labels))
        // The active card says so, and a model that isn't on disk offers Download (F-MODELS-8, F-MODELS-18).
        assertTrue("no ACTIVE badge", compose.shows(t("catalogItemCard.badge.active")))
        assertTrue("no active note", compose.shows(t("catalogItemCard.activeNote")))
        assertTrue("no NOT ON DISK badge", compose.shows(t("catalogItemCard.badge.notOnDisk")))
        assertTrue("no Download button", compose.shows(t("catalogItemCard.downloadAsset")))
        assertTrue("stand-ins are cached", compose.shows(t("catalogItemCard.badge.cached")))

        // Last used: F (used after the active model), then the active one, then G.
        compose.press(t("native.models.sortLastUsed"))
        assertEquals("LAST_USED", services.settings.modelSort)
        assertEquals(listOf(f.shortName, active.label, g.shortName), compose.orderOf(*labels))
        // Recently added: G (just now), the active model (its file's date), F (2001).
        compose.press(t("native.models.sortAdded"))
        assertEquals("ADDED", services.settings.modelSort)
        assertEquals(listOf(g.shortName, active.label, f.shortName), compose.orderOf(*labels))
        compose.press(t("native.models.sortSmart"))
        assertEquals(listOf(active.label, f.shortName, g.shortName), compose.orderOf(*labels))

        // Filters: On this phone keeps the three, Downloading is empty, Added by you keeps the two stand-ins, All brings every model back.
        compose.press(t("native.models.filterOnPhone"))
        assertEquals("ON_PHONE", services.settings.modelFilter)
        assertTrue(compose.shows(active.label) && compose.shows(f.shortName) && compose.shows(g.shortName))
        assertFalse("a model that isn't on disk is listed under On this phone", compose.shows(t("catalogItemCard.badge.notOnDisk")))
        compose.press(t("native.models.filterDownloading"))
        compose.waitForText(t("native.models.emptyFilter"))
        assertFalse(compose.shows(active.label))
        compose.press(t("native.models.filterMine"))
        compose.waitForText(f.shortName)
        assertTrue(compose.shows(g.shortName))
        assertFalse("the active model is not 'added by you'", compose.shows(active.label))
        compose.press(t("native.models.filterAll"))
        compose.waitForText(active.label)
        assertTrue(compose.shows(t("catalogItemCard.badge.notOnDisk")))
        assertEquals("ALL", services.settings.modelFilter)
    }

    @Test fun aStartedDownloadCanBeCancelledAndLeavesNothingOnDisk() {
        val smallest = services.catalog.models.filter { it.kind == AssetKind.LLM && !it.hidden && !it.id.startsWith("hf-") && !File(filesDir, it.filename).isFile }
            .minByOrNull { it.sizeBytes }
        assumeTrue("every catalog model is already installed", smallest != null)
        smallest!!
        val dest = File(filesDir, smallest.filename)
        val before = File(filesDir, "models").list().orEmpty().toSet()
        openCatalog()
        compose.waitForText(smallest.label)
        compose.pressUnder(smallest.label, t("catalogItemCard.downloadAsset"))
        val cancel = "✕ " + t("native.models.cancelDownload")
        compose.waitForText(cancel, 20_000)
        assertTrue("DOWNLOADING badge", compose.shows(t("catalogItemCard.badge.downloading")))
        // Let some bytes land (needs the internet; without it the card shows its error instead and the file never appears).
        val end = System.currentTimeMillis() + 15_000
        while (!dest.exists() && System.currentTimeMillis() < end && compose.shows(cancel)) Thread.sleep(300)
        android.util.Log.i("ModelCatalogDeviceTest", "bytes on disk when cancelling: ${dest.length()}")
        assertTrue("the download never started (no internet?): ${compose.shows(cancel)}", compose.shows(cancel))
        assertTrue("the drawer's disk bar counts what is downloading", AssetStore.downloadingBytes(filesDir) > 0)
        compose.press(cancel)
        compose.waitUntil(20_000) { !compose.shows(cancel) && !dest.exists() }
        assertFalse("the partial file stays after Cancel", dest.exists())
        assertEquals("nothing else left in models/", before, File(filesDir, "models").list().orEmpty().toSet())
        assertEquals(0L, AssetStore.downloadingBytes(filesDir))
        compose.waitForText(t("catalogItemCard.downloadAsset"))
        assertFalse("still DOWNLOADING after Cancel", compose.shows(t("catalogItemCard.badge.downloading")))
    }

    @Test fun anInstalledModelThatIsNotActiveCanBeRemovedAfterConfirmingAndUnlisted() {
        val active = services.activeModel()!!
        val f = fake("del", lastUsed = null, added = System.currentTimeMillis())
        val file = File(filesDir, f.filename)
        openCatalog()
        // Only the stand-in is listed, so the only 🗑️ on screen is its own (the active model has one too: never pressed).
        compose.press(t("native.models.filterMine"))
        compose.waitForText(f.shortName)
        assertFalse(compose.shows(active.label))
        assertEquals(1, compose.onAllNodesWithText("🗑️").fetchSemanticsNodes().size)

        // Cancel keeps the file.
        compose.press("🗑️")
        compose.waitForText(t("catalogItemCard.removeModelTitle"))
        compose.press(t("common.cancel"))
        compose.waitForTextGone(t("catalogItemCard.removeModelTitle"))
        assertTrue("cancel deleted the file", file.isFile)
        // Confirm deletes it; the entry stays listed as not on disk.
        compose.press("🗑️")
        compose.waitForText(t("catalogItemCard.removeModelTitle"))
        compose.press(t("catalogItemCard.removeAssetButton"))
        compose.waitUntil(20_000) { !file.exists() }
        compose.waitForText(t("catalogItemCard.badge.notOnDisk"))
        // Not on disk and added by the user: 🗑️ now takes it off the list, with its own confirmation.
        compose.press("🗑️")
        compose.waitForText(t("catalogItemCard.removeFromListTitle"))
        compose.press(t("common.cancel"))
        compose.waitForTextGone(t("catalogItemCard.removeFromListTitle"))
        assertTrue(services.discovered().any { it.id == f.id })
        compose.press("🗑️")
        compose.waitForText(t("catalogItemCard.removeFromListTitle"))
        compose.press(t("catalogItemCard.removeAssetButton"))
        compose.waitUntil(20_000) { services.discovered().none { it.id == f.id } }
        compose.waitForText(t("native.models.emptyFilter"))
        assertTrue("the active model's file is untouched", File(filesDir, active.filename).isFile)
        assertTrue(File(filesDir, "models/embedding.gguf").isFile)
    }

    @Test fun theHuggingFaceBrowserSearchesExpandsARepoAddsAFileAndGoesBack() {
        openCatalog()
        compose.press(t("native.browse.discoverTitle"))
        // Opening lists what is trending, without typing anything (F-HF-2). A repo card shows "N downloads · N likes".
        compose.waitForText(t("native.browse.ctaNote"))
        compose.waitUntil(60_000) { compose.shows("likes", substring = true) || compose.shows(t("native.browse.empty")) }
        assertTrue("no Hugging Face results (needs the internet)", compose.shows("likes", substring = true))
        // One search by name.
        compose.onNode(hasSetTextAction()).performTextInput("qwen2.5 0.5b instruct")
        compose.press("🔍")
        compose.waitUntil(60_000) { compose.shows("0.5b", substring = true) }
        // Size and sort chips run a new search (F-HF-5/6).
        compose.press("<1B")
        compose.press(t("native.browse.sortDownloads"))
        compose.waitUntil(60_000) { compose.shows("likes", substring = true) }
        // Open the first repo: its GGUF files (or the note that it has none).
        compose.onAllNodes(hasText("likes", substring = true) and hasClickAction())[0].performSemanticsAction(SemanticsActions.OnClick)
        compose.waitUntil(60_000) { compose.shows(".gguf", substring = true) || compose.shows(t("modelBrowser.noGgufFiles")) }
        // Add the first file to the list: it is then "in your models" with a Download button (F-HF-14/15). Removed in cleanUp.
        if (compose.shows(t("modelBrowser.addButton"))) {
            val before = services.discovered().map { it.id }.toSet()
            compose.onAllNodes(hasText(t("modelBrowser.addButton")) and hasClickAction())[0].performSemanticsAction(SemanticsActions.OnClick)
            compose.waitUntil(30_000) { services.discovered().any { it.id !in before } }
            compose.waitForText(t("native.models.inYourModels"))
        }
        // Back to the catalog.
        compose.press("‹ " + t("common.back"))
        compose.waitForText(t("modelCatalogScreen.subtitle"))
    }
}

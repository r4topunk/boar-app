package team.sopa.boar

import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.performScrollToNode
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
import team.sopa.boar.ui.I18n
import java.io.File

/**
 * Destructive paths (T1), on the throwaway devtest install only: the drawer's 🗑️ on a chat, a topic pack's delete
 * confirmation (cancelled: the pack stays), and Settings → Clear All Chat History with its confirmation.
 * Erasing the PIN's data is PinDeviceTest's; Purge All Data is PurgeDeviceTest's (it must stay last).
 */
@RunWith(AndroidJUnit4::class)
class DestructiveDeviceTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private fun t(key: String, vararg args: Pair<String, Any?>) = I18n.t(ctx, key, *args)
    private val services get() = BoarServices.get(ctx)
    private val opened = mutableListOf<ActivityScenario<MainActivity>>()
    private val stamp = System.currentTimeMillis() % 1_000_000

    @Before fun needsATestInstall() {
        assumeTrue("only on the throwaway devtest install", ctx.packageName.endsWith(".devtest"))
        assumeTrue("needs the chat screen (no PIN)", !services.pinLock.isSet)
    }

    @After fun cleanUp() {
        opened.forEach { runCatching { it.close() } }
        services.chats.listSessions().filter { it.title.startsWith("QA ") }.forEach { runCatching { services.chats.deleteSession(it.id) } }
    }

    private fun launch() = ActivityScenario.launch(MainActivity::class.java).also { opened += it }

    private fun chat(title: String): String {
        val s = services.chats.createSession(title)
        services.chats.addMessage(s.id, "user", "A question for $title", services.chats.newId())
        return s.id
    }

    /**
     * F9 (F-DRAWER-7): the 🗑️ next to a chat in the drawer deletes it at once. No dialog asks first. This documents the
     * CURRENT behavior; when a confirmation is added, this test should change to expect one.
     */
    @Test fun drawerTrashDeletesAChatWithoutAskingFirst() {
        val keep = "QA keep $stamp"
        val doomed = "QA delete $stamp"
        val keepId = chat(keep)
        val doomedId = chat(doomed)   // newest: listed first
        launch()
        compose.waitForChat()
        compose.press("☰")
        compose.waitForText(doomed)
        assertTrue(compose.shows(keep))

        compose.pressUnder(doomed, "🗑️")
        // F9: no confirmation dialog, the chat is already on its way out.
        assertEquals("a confirmation dialog appeared (F9 was fixed: update this test)", 0, compose.onAllNodes(isDialog()).fetchSemanticsNodes().size)
        compose.waitForTextGone(doomed)
        compose.waitUntil(10_000) { services.chats.listSessions().none { it.id == doomedId } }
        assertTrue("the other chat (not the one pressed) was deleted too", services.chats.listSessions().any { it.id == keepId })
        assertTrue(compose.shows(keep))
    }

    /** F-KNOW-19: a topic pack's 🗑️ asks first; Cancel leaves the pack on the phone. */
    @Test fun topicPackDeleteAsksAndCancelKeepsThePack() {
        val pack = services.catalog.models.firstOrNull { it.kind == AssetKind.CORPUS && it.format != "sqlite-pack" && !it.required && File(ctx.filesDir, it.filename).isFile }
        assumeTrue("no removable topic pack installed", pack != null)
        pack!!
        val file = File(ctx.filesDir, pack.filename)
        val size = file.length()
        launch()
        compose.openFromDrawer(t("nav.knowledge"))
        compose.waitForText(pack.label)
        compose.pressUnder(pack.label, "🗑️")
        compose.waitForText(t("catalogItemCard.removeCorpusTitle"))
        compose.press(t("common.cancel"))
        compose.waitForTextGone(t("catalogItemCard.removeCorpusTitle"))
        assertTrue("Cancel deleted the pack", file.isFile)
        assertEquals(size, file.length())
        assertTrue("the pack still reads as indexed", compose.shows(t("catalogItemCard.indexedNote")))
    }

    /** Settings → Clear All Chat History: Cancel keeps the chats, confirming empties them. */
    @Test fun clearAllChatsInSettingsAsksAndThenEmptiesTheChats() {
        chat("QA clear one $stamp"); chat("QA clear two $stamp")
        assertTrue(services.chats.listSessions().size >= 2)
        launch()
        compose.openFromDrawer(t("chatScreen.drawerItems.settings"))
        val clear = t("memorySettings.clearAllChatHistory")
        compose.waitUntil(30_000) { compose.onAllNodes(hasScrollAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasScrollAction()).performScrollToNode(hasText(clear))
        compose.press(clear)
        compose.waitForText(t("memorySettings.clearAllConfirmTitle"))
        compose.press(t("common.cancel"))
        compose.waitForTextGone(t("memorySettings.clearAllConfirmTitle"))
        assertTrue("Cancel cleared the chats", services.chats.listSessions().size >= 2)

        compose.press(clear)
        compose.waitForText(t("memorySettings.clearAllConfirmTitle"))
        compose.press(t("memorySettings.clearAllButton"))
        compose.waitForText(t("native.settings.clearChatsDone"))
        assertEquals("Clear All left chats behind", emptyList<String>(), services.chats.listSessions().map { it.title })
        // Back to the chat: the drawer lists nothing.
        compose.press("←")
        compose.waitForChat()
        compose.press("☰")
        compose.waitUntil(10_000) { compose.shows(t("drawer.recentSessions")) }
        assertFalse(compose.shows("QA clear", substring = true))
    }
}

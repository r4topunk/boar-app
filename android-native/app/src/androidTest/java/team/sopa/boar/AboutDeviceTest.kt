package team.sopa.boar

import android.content.ClipboardManager
import android.content.Context
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.performSemanticsAction
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import team.sopa.boar.app.BoarServices
import team.sopa.boar.ui.I18n
import team.sopa.boar.ui.about.AboutCredits

/**
 * About (F-ABOUT-*), opened from the BOAR mark at the top of the drawer: the version and build line, the credits list
 * expanding, the addresses (never opened, only copied on long press) and the way back.
 */
@RunWith(AndroidJUnit4::class)
class AboutDeviceTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private fun t(key: String, vararg args: Pair<String, Any?>) = I18n.t(ctx, key, *args)
    private val opened = mutableListOf<ActivityScenario<MainActivity>>()

    @After fun closeScreens() { opened.forEach { runCatching { it.close() } } }

    private fun openAbout(): ActivityScenario<MainActivity> {
        assumeTrue("needs the chat screen (no PIN)", !BoarServices.get(ctx).pinLock.isSet)
        val scenario = ActivityScenario.launch(MainActivity::class.java).also { opened += it }
        compose.waitForChat()
        compose.press("☰")
        // The BOAR mark and name at the top of the drawer open About; its image carries the "About" description.
        val about = t("chatScreen.drawerItems.about")
        compose.waitUntil(15_000) { compose.onAllNodes(hasContentDescription(about) and hasClickAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasContentDescription(about) and hasClickAction()).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForText(t("aboutScreen.title"))
        return scenario
    }

    /** BuildConfig constants are inlined into this test at compile time; read them from the installed app instead. */
    private fun buildConfig(name: String): String = Class.forName("team.sopa.boar.BuildConfig").getField(name).get(null) as String

    @Test fun theVersionBuildAndEngineLineIsShown() {
        openAbout()
        val gitSha = buildConfig("GIT_SHA")
        val info = listOfNotNull(
            runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrNull() ?: "—",
            gitSha.ifEmpty { null },
            buildConfig("BUILD_DATE"),
        ).joinToString(" · ")
        val debug = (ctx.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val badge = t("aboutScreen.versionBadge", "version" to info, "build" to t(if (debug) "aboutScreen.buildDevelopment" else "aboutScreen.buildRelease"))
        compose.waitForText("llama.cpp ·", substring = true)
        val shown = compose.onAllNodes(hasText("llama.cpp ·", substring = true)).fetchSemanticsNodes().map { it.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.Text)?.joinToString { s -> s.text } }
        assertTrue("version line is '$shown', expected to contain '$badge'", shown.any { it?.contains(badge) == true })
        assertTrue("the build must name the commit it came from (BuildConfig.GIT_SHA is empty)", gitSha.isNotEmpty())
        assertTrue("the commit '$gitSha' is not in the version line", compose.shows(gitSha, substring = true))
        assertTrue(compose.shows("llama.cpp ·", substring = true))
        // The thread: tagline, bio, the posts.
        assertTrue(compose.shows(t("native.about.bio")))
        assertTrue(compose.shows(t("native.about.post.why")))
        assertTrue(compose.shows(t("native.about.post.offline")))
        assertTrue(compose.shows(t("native.about.holdToCopy")))
    }

    @Test fun theCreditsExpandAndCollapse() {
        openAbout()
        // The first four credits are listed; the rest wait behind "All N credits".
        val libs = AboutCredits.libraries
        assertTrue(compose.shows(libs[0].first))
        val beyond = libs.last().first
        assertFalse("'$beyond' should be hidden until the list is expanded", compose.shows(beyond))
        val all = t("native.about.creditsAll", "n" to 98765)
        val prefix = all.substringBefore("98765")
        compose.press(prefix, substring = true)
        compose.waitForText(beyond)
        assertTrue("licenses are listed with their names", compose.shows(libs[0].second) )
        val model = BoarServices.get(ctx).activeModel()!!
        assertTrue("the installed model is credited", compose.shows(model.label))
        compose.press(t("native.about.creditsLess"))
        compose.waitForTextGone(beyond)
    }

    @Test fun addressesAreListedAndLongPressCopiesThem() {
        openAbout()
        val links = listOf("github.com/rferrari/boar-app", "boarapp.com", "x.com/boar_app", "farcaster.xyz/boarapp", "huggingface.co/datasets/r4topunk/boar-packs")
        for (l in links) assertTrue("missing address $l", compose.shows(l))
        // The team, with their X handles.
        assertTrue(compose.shows("r4to · @r4topunk"))
        // Long press copies the address (nothing is opened): the clipboard holds it.
        compose.onNode(hasText("boarapp.com")).performSemanticsAction(SemanticsActions.OnLongClick)
        compose.waitForIdle()
        assertEquals("boarapp.com", clipboard())
        compose.onNode(hasText("r4to · @r4topunk")).performSemanticsAction(SemanticsActions.OnLongClick)
        compose.waitForIdle()
        assertEquals("a team member's address copies as the X link", "x.com/r4topunk", clipboard())
    }

    @Test fun doneAndBackReturnToTheChat() {
        val scenario = openAbout()
        compose.press(t("common.done"))
        compose.waitForChat()
        compose.press("☰")
        compose.waitUntil(15_000) { compose.onAllNodes(hasContentDescription(t("chatScreen.drawerItems.about")) and hasClickAction()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(hasContentDescription(t("chatScreen.drawerItems.about")) and hasClickAction()).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForText(t("aboutScreen.title"))
        scenario.onActivity { it.onBackPressedDispatcher.onBackPressed() }
        compose.waitForChat()
    }

    private fun clipboard(): String? {
        var text: String? = null
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            text = cm.primaryClip?.getItemAt(0)?.text?.toString()
        }
        return text
    }
}

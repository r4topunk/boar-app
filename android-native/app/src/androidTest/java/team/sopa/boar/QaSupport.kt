package team.sopa.boar

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performSemanticsAction

/** Helpers shared by the QA device tests that drive the real MainActivity (drawer and screens) with semantic clicks. */

/** Waits until the chat screen is up (its message field exists). */
internal fun ComposeTestRule.waitForChat(timeoutMs: Long = 60_000) =
    waitUntil(timeoutMs) { onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }

internal fun ComposeTestRule.shows(text: String, substring: Boolean = false): Boolean =
    onAllNodesWithText(text, substring = substring).fetchSemanticsNodes().isNotEmpty()

internal fun ComposeTestRule.waitForText(text: String, timeoutMs: Long = 30_000, substring: Boolean = false) {
    try { waitUntil(timeoutMs) { shows(text, substring) } }
    catch (e: Throwable) { throw AssertionError("'$text' did not appear within ${timeoutMs / 1000} s", e) }
}

internal fun ComposeTestRule.waitForTextGone(text: String, timeoutMs: Long = 30_000, substring: Boolean = false) {
    try { waitUntil(timeoutMs) { !shows(text, substring) } }
    catch (e: Throwable) { throw AssertionError("'$text' is still on screen after ${timeoutMs / 1000} s", e) }
}

/** Presses the clickable node showing [text] (a heading with the same text next to a button is skipped). */
internal fun ComposeTestRule.press(text: String, substring: Boolean = false) {
    onNode(hasText(text, substring = substring) and hasClickAction()).performSemanticsAction(SemanticsActions.OnClick)
    waitForIdle()
}

/**
 * ☰ on the chat screen, then the drawer entry [label]. The chat can show a button with the same words (Model Catalog),
 * so the entry is the leftmost match: the drawer slides in from the left edge.
 */
internal fun ComposeTestRule.openFromDrawer(label: String) {
    waitForChat()
    press("☰")
    waitForText(label)
    val match = hasText(label) and hasClickAction()
    waitUntil(10_000) { onAllNodes(match).fetchSemanticsNodes().isNotEmpty() }
    // Let the drawer finish opening before looking at where its entries are.
    waitForIdle()
    val nodes = onAllNodes(match).fetchSemanticsNodes()
    val idx = nodes.indices.minByOrNull { nodes[it].boundsInRoot.left } ?: throw AssertionError("no drawer entry '$label'")
    onAllNodes(match)[idx].performSemanticsAction(SemanticsActions.OnClick)
    waitForIdle()
}

/**
 * Presses the [action] node (🗑️, Download…) that sits first under the node showing [label] (a card's title, a chat
 * row's title): the screens repeat the same button on every card, and nothing else tells them apart.
 */
internal fun ComposeTestRule.pressUnder(label: String, action: String) {
    val top = onAllNodesWithText(label)[0].fetchSemanticsNode().boundsInRoot.center.y
    val nodes = onAllNodesWithText(action).fetchSemanticsNodes()
    val idx = nodes.indices.filter { nodes[it].boundsInRoot.center.y >= top - 8 }.minByOrNull { nodes[it].boundsInRoot.center.y }
        ?: throw AssertionError("no '$action' under '$label'")
    onAllNodesWithText(action)[idx].performSemanticsAction(SemanticsActions.OnClick)
    waitForIdle()
}

/** The vertical position of the first node showing [text]; used to read the order cards are listed in. */
internal fun ComposeTestRule.topOf(text: String): Float = onAllNodesWithText(text)[0].fetchSemanticsNode().boundsInRoot.top

/** Titles in the order they are listed on screen. */
internal fun ComposeTestRule.orderOf(vararg titles: String): List<String> = titles.sortedBy { topOf(it) }

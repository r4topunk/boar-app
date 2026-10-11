/** The chat's AnswerContext from the saved settings (tone, custom prompt, max tokens) and the conversation so far. */
import type { AnswerContext } from "../../routing/answer";
import { getCustomSystemPrompt, getMaxTokens, getPersonalityId } from "../../models/settings";
import { getPersonality } from "../../constants/personalities";
import { chatAnswerContext, chatHistory } from "./runChatAnswer";

export async function loadChatAnswerContext(
  prior: { role: "user" | "assistant"; text: string }[],
  summary: string | null
): Promise<AnswerContext> {
  const [maxTokens, personalityId, customPrompt] = await Promise.all([getMaxTokens(), getPersonalityId(), getCustomSystemPrompt()]);
  const personality = getPersonality(personalityId);
  return chatAnswerContext({
    systemPrompt: personalityId === "custom" ? customPrompt : personality.systemPrompt,
    styleReminder: personalityId === "custom" ? undefined : personality.styleReminder,
    history: chatHistory(prior, summary),
    maxTokens,
  });
}

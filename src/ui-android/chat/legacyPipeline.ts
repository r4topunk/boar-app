/**
 * Dev-only switch back to the legacy chat path (runAdaptiveChat). Read from the app's settings.json key
 * `legacyChatPipeline` (set by hand in a development build); release builds always answer through answerService.
 * Kept under src/ui-android so the engine files (src/models/settings.ts) stay byte-identical to the claim build.
 */
import * as FileSystem from "expo-file-system/legacy";

export async function getLegacyChatPipeline(isDev: boolean = typeof __DEV__ !== "undefined" && __DEV__): Promise<boolean> {
  if (!isDev) return false;
  try {
    const raw = await FileSystem.readAsStringAsync(`${FileSystem.documentDirectory}settings.json`);
    return (JSON.parse(raw) as { legacyChatPipeline?: unknown }).legacyChatPipeline === true;
  } catch {
    return false;
  }
}

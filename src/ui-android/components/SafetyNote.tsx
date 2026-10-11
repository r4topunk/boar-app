/**
 * The note under a health, first-aid or safety answer (answerBridge.showsSafetyNote): the emergency-services line and
 * the review caveat. The caveat is shown verbatim, in every language: the cards' texts were reviewed by AI, not by a
 * clinician.
 */
import React from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "./AppText";

export const SAFETY_CAVEAT = "AI-reviewed, not clinically reviewed";

export function SafetyNote({ emergencyLine, color, borderColor }: { emergencyLine: string; color?: string; borderColor?: string }) {
  return (
    <View style={[styles.note, borderColor ? { borderColor } : null]} accessibilityLabel={`${emergencyLine}. ${SAFETY_CAVEAT}.`}>
      <Text style={[styles.line, color ? { color } : null]}>{emergencyLine}</Text>
      <Text style={[styles.caveat, color ? { color } : null]}>{SAFETY_CAVEAT}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { marginTop: 8, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, gap: 2 },
  line: { fontSize: 13, fontWeight: "600" },
  caveat: { fontSize: 12, opacity: 0.8 },
});

/** The emergency-services line, by UI language (kept here so the shared locale files stay as in the claim build). */
const EMERGENCY_LINE: Record<string, string> = {
  en: "Not a substitute for emergency services. In an emergency, call your local emergency number.",
  pt: "Não substitui os serviços de emergência. Numa emergência, ligue para o número de emergência local.",
};
export function emergencyLineFor(language: string | undefined): string {
  return EMERGENCY_LINE[(language ?? "en").slice(0, 2)] ?? EMERGENCY_LINE.en;
}

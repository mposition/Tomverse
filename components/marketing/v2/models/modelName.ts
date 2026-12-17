import type { Language } from "@/lib/language";

/**
 * Provider model names can end in an English capability note, such as
 * "(Non-Reasoning)". The name itself stays as the provider writes it; only a
 * known note in parentheses is translated for the visitor's language.
 */
const CAPABILITY_NOTES: Partial<Record<Language, Record<string, string>>> = {
  ko: { "non-reasoning": "비추론", reasoning: "추론" },
};

export function localizedModelName(name: string, lang: Language): string {
  const notes = CAPABILITY_NOTES[lang];
  if (!notes) return name;
  return name.replace(/\(([^()]+)\)/g, (match, note: string) => {
    const translated = notes[note.trim().toLowerCase()];
    return translated ? `(${translated})` : match;
  });
}

import type { Language } from "../../../../lib/language";
import { desktopPrivacyCopy } from "../../../../locales/desktopPrivacy";

export function MemoryPrivacySettings({ language, openMemory, openPrivacy, openHistory }: {
  language: Language; openMemory: () => void; openPrivacy: () => void; openHistory: () => void;
}) {
  const copy = desktopPrivacyCopy(language);
  return <section className="execution-settings memory-privacy">
    <h2>{copy.title}</h2>
    <p>{copy.summary}</p>
    <ul>
      <li>
        <div><strong>{copy.chat}</strong><p>{copy.chatMemory}</p></div>
        <button className="soft" type="button" onClick={openMemory}>{copy.accountSettings}</button>
      </li>
      <li>
        <div><strong>{copy.codeMemory}</strong><p>{copy.codeTransfer}</p></div>
        <span>{copy.selectedOnly}</span>
      </li>
      <li>
        <div><strong>{copy.providers}</strong><p>{copy.providerPolicy}</p></div>
        <button className="soft" type="button" onClick={openPrivacy}>{copy.viewPolicy}</button>
      </li>
      <li>
        <div><strong>{copy.localHistory}</strong><p>{copy.historyDetail}</p></div>
        <button className="soft" type="button" onClick={openHistory}>{copy.manageHistory}</button>
      </li>
    </ul>
  </section>;
}

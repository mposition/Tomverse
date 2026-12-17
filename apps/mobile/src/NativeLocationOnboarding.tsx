import { useState } from "react";
import { MapPin } from "lucide-react";
import { mobileCopy, type MobileLanguage } from "../../../locales/mobile";
import { mobileLocationConsentCopy } from "../../../locales/mobileLocationConsent";
import { nativeLocationConsent } from "./chatLocation";
import { Sheet } from "./Sheet";

// App Review 5.1.1(iv): an explanation before the OS request has one neutral "Continue"
// action that always leads to the OS request; it offers no way to postpone or skip it.
// The user's decision is made in the OS dialog and the sheet closes whatever it is.
export function NativeLocationOnboarding({ language, consent = nativeLocationConsent }: {
  language: MobileLanguage; consent?: typeof nativeLocationConsent;
}) {
  const [open, setOpen] = useState(() => consent.needsPrompt());
  const [busy, setBusy] = useState(false);
  const copy = mobileLocationConsentCopy[language];
  if (!open) return null;
  return <Sheet title={copy.title} className="location-onboarding">
    <div className="location-onboarding-copy"><MapPin size={30} aria-hidden="true" /><p>{copy.description}</p><p className="field-hint">{copy.control}</p></div>
    <div className="sheet-footer"><button type="button" className="primary" data-testid="location-onboarding-continue" disabled={busy} onClick={() => {
      setBusy(true);
      void consent.accept().catch(() => undefined).finally(() => setOpen(false));
    }}>{busy ? mobileCopy[language].loading : copy.proceed}</button></div>
  </Sheet>;
}

import { useState, type FormEvent } from "react";
import type { Language } from "../../../../lib/language";
import { desktopProviderCliCopy } from "../../../../locales/desktopProviderCli";
import { desktopCliAccountCopy } from "../../../../locales/desktopCliAccount";
import { cliProviders, providerClis, type CliAccount, type CliPathCheck, type CliPaths, type CliProvider, type SavedCliPath } from "../code-execution";

type Copy = (typeof desktopProviderCliCopy)[Language];

export function ProviderCliSettings({ language, paths, provider, goTo, authFixture }: {
  language: Language;
  paths: CliPaths;
  provider?: CliProvider;
  goTo: (next: "list" | CliProvider) => void;
  authFixture: boolean;
}) {
  const copy = desktopProviderCliCopy[language];
  if (provider) return <CliConnection key={provider} provider={provider} saved={paths[provider]} copy={copy}
    accountCopy={desktopCliAccountCopy[language]} authFixture={authFixture} onBack={() => goTo("list")} />;
  return <section className="settings provider-cli-settings">
    <h2>{copy.heading}</h2>
    <p>{copy.intro}</p>
    <ul className="provider-cli-list">
      {cliProviders.map((id) => {
        const saved = paths[id];
        const name = providerClis[id];
        const action = saved ? copy.change : copy.configure;
        return <li key={id}>
          <span>{name}{id === "deepseek" && ` · ${copy.preview}`}</span>
          <small>{saved ? copy[saved.status] : copy.unconfigured}</small>
          <button className="soft" type="button" aria-label={`${name} · ${action}`} onClick={() => goTo(id)}>{action}</button>
        </li>;
      })}
    </ul>
  </section>;
}

function CliConnection({ provider, saved, copy, accountCopy, authFixture, onBack }: {
  provider: CliProvider;
  saved?: SavedCliPath;
  copy: Copy;
  accountCopy: (typeof desktopCliAccountCopy)[Language];
  authFixture: boolean;
  onBack: () => void;
}) {
  const [path, setPath] = useState(saved?.path ?? "");
  const [pending, setPending] = useState<"browse" | "save" | "remove" | "account" | "guide" | null>(null);
  const [feedback, setFeedback] = useState<CliPathCheck | null>(null);
  const [account, setAccount] = useState<CliAccount | null>(null);
  const busy = pending !== null;
  const result = feedback ?? (saved?.path === path ? saved : undefined);
  const fixtureAvailable = authFixture && provider === "anthropic";

  async function act(operation: NonNullable<typeof pending>, action: () => Promise<void>) {
    setPending(operation);
    try { await action(); }
    catch { setFeedback({ status: "checkFailed" }); }
    finally { setPending(null); }
  }

  function check(event: FormEvent) {
    event.preventDefault();
    if (busy || !path.trim()) return;
    setAccount(null);
    void act("save", async () => {
      const selected = path.trim();
      const result = await window.desktop.saveCliPath({ provider, path: selected });
      setPath(selected);
      setFeedback(result);
    });
  }

  return <section className="settings provider-cli-settings">
    <h2>{providerClis[provider]}{provider === "deepseek" && ` · ${copy.preview}`}</h2>
    <p>{copy.details}</p>
    <form className="provider-cli-connection" onSubmit={check}>
      <label htmlFor="provider-cli-path">{copy.path}</label>
      <input id="provider-cli-path" aria-describedby="provider-cli-result" value={path} maxLength={4096} disabled={busy} spellCheck={false} onChange={(event) => {
        setPath(event.currentTarget.value);
        setFeedback(null);
        setAccount(null);
      }} />
      <div className="provider-cli-actions">
        <button className="soft" type="button" disabled={busy} onClick={() => void act("browse", async () => {
          const chosen = await window.desktop.chooseCliPath();
          if (chosen === null) return;
          setPath(chosen);
          setFeedback(null);
          setAccount(null);
        })}>{copy.browse}</button>
        <button className="primary" type="submit" disabled={busy || !path.trim()}>{pending === "save" ? copy.checking : copy.check}</button>
        {saved && <button className="soft" type="button" disabled={busy} onClick={() => void act("remove", async () => {
          await window.desktop.removeCliPath(provider);
          setPath("");
          setFeedback(null);
          setAccount(null);
        })}>{copy.remove}</button>}
      </div>
      <div className="provider-cli-result" id="provider-cli-result" role="status">
        {result && <>{copy[result.status]}{result.status === "pathVerified" && ` · ${result.version}`}</>}
      </div>
    </form>
    <dl className="provider-cli-account" aria-live="polite">
      <dt>{accountCopy.account}</dt>
      <dd>{provider === "openai" ? accountCopy.codexApproval : accountCopy[account?.status ?? "accountUnknown"]}</dd>
      <dt>{accountCopy.billing}</dt>
      <dd>{accountCopy[account?.billingSource ?? "unknown"]}</dd>
    </dl>
    <p>{copy.credentials}</p>
    {fixtureAvailable && <p>{accountCopy.fixture}</p>}
    <div className="provider-cli-actions">
      {(provider === "openai" || provider === "anthropic") && <button className="soft" type="button" disabled={busy}
        onClick={() => void act("guide", () => window.desktop.openCliAuthGuide(provider))}>{accountCopy.guide}</button>}
      {fixtureAvailable && <button className="soft" type="button" disabled={busy || saved?.status !== "pathVerified" || saved.path !== path}
        onClick={() => void act("account", async () => {
          setAccount(null);
          setFeedback(null);
          setAccount(await window.desktop.checkCliAccount(provider));
        })}>{pending === "account" ? copy.checking : accountCopy.check}</button>}
      <button className="soft" type="button" disabled={busy} onClick={onBack}>{copy.heading}</button>
    </div>
  </section>;
}

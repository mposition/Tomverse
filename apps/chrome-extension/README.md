# Tomverse for Chrome

Lets the Tomverse Desktop Code agent drive tabs in the person's own Chrome, next to the in-app browser panel, and lets the person ask
the open Code task a question from Chrome's side panel. It is a prototype behind the Desktop switch "Let Code control Chrome too", which is off by
default.

## How the pieces fit

```
Code agent (any provider) -> browser_* tools -> Desktop bridge -> chrome-link (named pipe) -> native host -> this extension -> chrome.debugger
```

- The tools, site rules, per-action cards, per-site approval and Read only are the same as for the panel. Only the last step differs: a
  navigate with `in: "chrome"` opens the agent's own tab, and the next calls go to that tab.
- The agent only controls the tab it opened, kept in a blue "Tomverse" tab group. It never attaches to a tab the person opened. Closing the
  tab, or "Take over" in the side panel or Chrome's debugging bar, gives it back and stops the agent until the person resumes it.
- The native host (`apps/desktop/src/chrome-host/host.ts`) is a small separate program. It connects to the running Desktop over a per-run
  named pipe, and both sides prove a per-run secret to each other (HMAC over fresh nonces) before any message is relayed. The host
  manifest allows only this extension's id.
- Desktop registers the host when that switch is turned on and removes it when turned off: on Windows one key under
  `HKCU\Software\Google\Chrome\NativeMessagingHosts\app.tomverse.desktop`, elsewhere a manifest in Chrome's per-user folder.
- Approvals stay in Desktop. The side panel shows that a card is waiting; it never approves.

## Try it locally

1. In Tomverse Desktop (a development build), in the Code browser settings, turn on "Let Code use the browser panel", then "Let Code control Chrome too".
2. Open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and pick this folder. The `key` in `manifest.json` pins the
   id to `ikdginiachbpajojnipdengelibnfnae`, the id the host manifest allows.
3. Ask a Code task to open a page "in Chrome". Open the side panel from the extension's toolbar button to follow the task or ask it.

Packaged Desktop builds do not ship the host program yet (the Electron app cannot run as Node there); they say so in the setting.

## Tests

- `apps/desktop/tests/chromeControl.test.ts` and `chromeLink.test.ts`: routing, rules, the pipe handshake, registration (with a fake
  registry; the real one is never touched).
- `apps/desktop/tests/chromeExtension.e2e.ts`: this folder loaded unpacked in Playwright's Chromium with a throwaway profile; only the
  native host is replaced by a WebSocket of the test.

## Not done here

Publishing to the Chrome Web Store is an owner decision. A store build gets a different id, so the host manifest's `allowed_origins`
and `CHROME_EXTENSION_ID` change with it.

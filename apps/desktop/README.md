# Tomverse Desktop

This workspace contains the Electron main process, a sandboxed preload and local Vite renderer, and a separate Code runtime process that bundles the existing Tomverse CLI headless entry. The approval window is owned by the main process. The renderer receives app capabilities through named IPC methods.

The default build starts with no signed-in Desktop account. Chat, Review, Plugins and the account surface open the existing Tomverse web app. The local-only integration fixture starts a temporary fake HTTP server and fresh application profile. It exercises the real Code runtime and is excluded from packaged builds.

A connected Desktop Chat account reads its web history through the same conversation API. The server-side `TOMVERSE_DESKTOP_CHAT_WRITE_ENABLED` switch defaults off and requires Desktop authentication. Once enabled, Desktop uses the existing Chat model and credit checks for text questions. Deleting a conversation requires confirmation in the app.

`TOMVERSE_DESKTOP_REVIEW_ENABLED` also defaults off. It controls Desktop Review execution and authenticated image workspace requests. Review uses the existing routing, admission, and model entitlements. Image generation uses the server's catalogue and quoted price for each model and starts when the user confirms Generate.

## Run on your development machine

From the repository root, with the workspace dependencies and Electron binary installed:

```sh
npm run desktop:build
npm run desktop:start
npm run desktop:typecheck
npm run desktop:test:e2e
```

For the Desktop and mobile device-auth database regression suite, set `TEST_DATABASE_URL` to a dedicated, disposable loopback PostgreSQL database with a test marker in its name. Run `npm run desktop:test:db` to apply migrations, check for schema drift, and run the integration tests. The tests reset fixture tables in that database.

The packaged smoke test is read-only against the package. It starts the packaged executable with a temporary profile and checks the renderer, title, brand asset, default update state, and fixture exclusion.

```sh
npm run desktop:package -- --platform=win32 --arch=x64
npm run desktop:pack:verify
```

The packager targets Windows x64, macOS x64/arm64, and Linux x64. Local bundles go to `dist/package` under this workspace. Packaging on macOS is required for Apple signing. macOS notarization and an installed Linux distribution remain release work.

After building the Windows x64 bundle, use a Windows SDK Developer PowerShell to make an unsigned MSIX. Set the publisher to the exact subject of the certificate used to sign the package. Pass `--makeappx` with the SDK executable path if it is unavailable on PATH. The MSIX must be signed with a trusted certificate before installation.

```powershell
npm run desktop:package:msix -- --publisher "CN=Your signing certificate subject"
```

## Update channel

Release builds can embed a deployment-controlled HTTPS origin through `TOMVERSE_DESKTOP_UPDATE_ORIGIN` at build time. The feed endpoint is `/desktop/updates/{platform}/{arch}/{currentVersion}`. The packaged Windows path requires a signed, directly installed MSIX. Windows App Installer manages updates for packages installed through an App Installer manifest. The macOS path uses Electron’s native updater with a signed app and JSON feed. Linux updates follow the supported distribution package path.

The app checks periodically when an update channel is configured. Settings shows download readiness and prompts for a restart. Chat writes and active Code tasks prevent update installation. Signed updates, feed responses and cross-version installation require release artifacts and separate verification.

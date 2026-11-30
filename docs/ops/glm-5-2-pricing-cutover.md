# GLM-5.2 production pricing cutover

[Issue #1277](https://github.com/mposition/Tomverse/issues/1277) tracks the production cutover. The owner verified the target in [issue #256](https://github.com/mposition/Tomverse/issues/256#issuecomment-5187281836). The [Z.AI price list](https://docs.z.ai/guides/overview/pricing#text-models) and `zhipu-glm-5.2-2026-08-04` profile agree at USD 1.40 input, 0.26 cached input and 4.40 output per million tokens.

## Readback on 2026-11-30

- Railway's production `Tomverse` service had a successful `main` deployment at `7f8324d3d0`. That commit contains the verified profile.
- The database price triple and the Railway override triple both resolved to the target at the published precision. The stored and environment cache multipliers were `0.185714285714`, and the profile uses `0.26 / 1.4`.
- GLM-5.2 was disabled and unlisted, with `zhipu-glm-5-3` recorded as its replacement. A read-only query found zero settled GLM-5.2 reservations in the preceding 30 days.
- The production row has been edited since seeding and has a model-disable audit trail. The shipped seed cleanup matches the old fallback triple `0.5 / 1 / 0.2`. The separate migration named in the historical issue comment was absent from the release branches and production migration history.

The resolver was exercised with the production row and environment values, then with each override removed in a local process. All four cases returned the published rates at their quoted precision.

| Overrides supplied | `costSource` |
|---|---|
| Database and Railway | `model_registry_override` |
| Database only | `model_registry_override` |
| Railway only | `registry_env_override` |
| Neither | `registry` |

## Production procedure after approval

1. Record the owner's approval for the pricing configuration change. In the Railway production dashboard, confirm that the active `Tomverse` deployment succeeded and contains the profile. Read back the three variables and the exact three stored price values, model settings and `updatedAt` for `glm-5.2`. Keep the exact rollback values with the change record. Pause if the price, model status or target deployment has drifted from the approved cutover.
2. Remove `CHAT_MODEL_GLM_5_2_INPUT_USD_PER_MILLION`, `CHAT_MODEL_GLM_5_2_OUTPUT_USD_PER_MILLION` and `CHAT_MODEL_GLM_5_2_CACHED_INPUT_PRICE_MULTIPLIER` in one Railway change. Wait for the resulting production deployment to report `SUCCESS`. Verify the keys are absent from the active service and its shared settings, and that the database override still resolves to the agreed rates.
3. In production Admin Models, reload the row and clear all three price fields in a single save, preserving the disabled status, replacement, credit weight and other model settings. The audited `PATCH /api/admin/models/glm-5.2` also accepts `null` for all three price fields. If using the API, submit the fresh model form and its `readAt` timestamp from the list. The save follows the [existing approval flow](../policy/admin-sole-approver.md) for a disabled model. On a stale-write response, reload and recheck the proposed change before submitting again.
4. Read back the three database columns as `NULL` and verify the deployed resolver returns `costSource=registry`, version `zhipu-glm-5.2-2026-08-04` and the published rates. Record the deployment and audit reference. If the model is later activated through an approved change, verify the first new settled reservations against those same values. While it remains disabled, record reservation verification as pending and leave the model disabled.
5. If pricing drifts, use the same audited model editor to restore the recorded database price triple. Restore the recorded Railway variables and verify a successful deployment if a full configuration rollback is needed. Keep historical `ChatCreditReservation.pricingSnapshot` values intact throughout.

## Read-only verification

In PowerShell on a local checkout of the active production commit, use an authenticated Railway CLI to run the existing read-only database pricing report. Set `$projectId`, `$environmentId` and `$serviceId` to the verified Tomverse production service context. The report can exit nonzero for other models, so check the `glm-5.2` entry and require `source=model_registry`.

```powershell
$report = railway run --project $projectId --environment $environmentId --service $serviceId --no-local -- node --conditions=react-server --import tsx scripts/check-model-pricing-db.mjs --json | ConvertFrom-Json
if ($report.source -ne 'model_registry') { throw 'Production model registry could not be read.' }
$entry = $report.entries | Where-Object modelId -eq 'glm-5.2'
if (-not $entry) { throw 'GLM-5.2 was missing from the production report.' }
$entry | Select-Object enabled, stored, effective, costSource, pricingVersion
```

Run the queries below in the production PostgreSQL console with an existing production read credential. The second query returns at most 20 recent pricing snapshots without account, request or message identifiers.

```sql
BEGIN READ ONLY;
SET LOCAL statement_timeout = '6s';

SELECT id, enabled, status, "publiclyListed", "replacementModelId",
       "creditWeight", "updatedAt", "inputUsdPerMillionTokens",
       "outputUsdPerMillionTokens", "cachedInputPriceMultiplier"
FROM public."ModelRegistryEntry"
WHERE id = 'glm-5.2';

SELECT "createdAt", "pricingSnapshot"->>'costSource' AS cost_source,
       "pricingSnapshot"->>'pricingVersion' AS pricing_version,
       "pricingSnapshot"->>'inputUsdPerMillionTokens' AS input_usd_per_million,
       "pricingSnapshot"->>'outputUsdPerMillionTokens' AS output_usd_per_million,
       "pricingSnapshot"->>'cachedInputPriceMultiplier' AS cached_multiplier
FROM public."ChatCreditReservation"
WHERE "modelId" = 'glm-5.2' AND status = 'settled'
  AND "expiresAt" >= now() - interval '30 days'
  AND "createdAt" >= now() - interval '30 days'
ORDER BY "createdAt" DESC LIMIT 20;

ROLLBACK;
```

From a local release checkout in PowerShell, `npm run check:model-pricing` and `node --import tsx --test tests/modelPricing.test.mjs` check the compiled profile and the override precedence. These commands use local code without production credentials.

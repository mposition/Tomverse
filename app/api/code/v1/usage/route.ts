export const dynamic = "force-dynamic";

import { GET as keyUsage } from "@/app/api/v1/usage/route";
import { codeCappedContinuationEnabled } from "@/lib/externalApiCatalogCore";

// The same key usage on the coding API: one key, one cap, one ledger for both APIs.
export async function GET(request: Request) {
    const response = await keyUsage(request);
    if (response.ok && codeCappedContinuationEnabled(process.env)) {
        response.headers.set("x-tomverse-code-capped-continuation", "key-cap-v1");
    }
    return response;
}

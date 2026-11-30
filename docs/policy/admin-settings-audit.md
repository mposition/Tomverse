# Administrator settings audit records

The Platform Settings route records changes to stored feature flags, the guest leading model and lineup, the voice model and the Review provider defaults. The Billing Settings route records changes to the guest leading model, the plan's monthly and annual USD prices, and the validated localized plan and credit pack price catalog. These values determine what the application offers or quotes and have bounded types that can be stored in the audit chain.

Each completion entry puts the stored values under `metadata.changes`. A changed field has a `before` and an `after`. A missing stored value is `null`. A stored value that cannot be validated is `{ "redacted": true }`. Unchanged fields have no entry in `changes`. The Platform Settings completion entry lists the submitted setting names under `fields`, so a submitted no-op can be distinguished from a setting outside the request.

The Platform Settings attempt entry records field names and the corresponding completion includes `startedAuditId`. The write and its completion entry commit together through the existing append path. Voice, Review and Billing Settings use their existing completion action. A failed Platform Settings save can leave an attempt entry alone.

Admin route changes to these keys go through the audited transaction. The standalone feature setters still used by integration fixtures do not append audit entries.

The audit payload uses an explicit list of fields. Credentials, free-form text, Stripe identifiers and promotion codes are excluded. Billing records the number of promotions in the submitted list for operational context. Existing billing snapshots and historical audit entries retain the values originally recorded.

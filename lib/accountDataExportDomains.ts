// Which account data domains the unified export covers, how much of each, and
// why anything is withheld (PRIVACY-02).
//
// Deliberately free of Prisma and of `server-only`, so the registry validator
// can import it. The states live here, the registry YAML has to agree with
// them, and lib/accountDataExport.ts has to supply a fetcher for every domain
// that is exported at all. None of the three can drift without a check failing.
//
// Four states, and the distinction between the middle two is the whole design:
//
//   included          the row is the user's data; they receive all of it.
//   included_filtered the row mixes the user's data with Tomverse's internals,
//                     so they receive a projection and are told what was held
//                     back and why. Excluding the whole table instead would
//                     throw away the point of having a field allowlist -- and
//                     Apple's account-deletion guidance is explicit that
//                     account data is in scope except what must be retained,
//                     with the user told when something is.
//   excluded          nothing in the row is the user's data.
//   unverified        nobody has decided yet. Blocks PRIVACY-02 rather than
//                     being read as safe, and must be zero at the release gate.
//                     AMUX v4 actor-linked domains intentionally remain in
//                     this state until deletion and export gates are approved.
//
// The filtered case is common rather than a drafting accident: a table recording
// something a person did almost always also records what it cost Tomverse,
// which idempotency key deduplicated it, or which digest reconciles it.
//
// `publicName` is what appears in the export. Prisma model names are internal
// and change with refactors; a file a user downloaded two years ago should
// still parse.

export type ExportDomainState = "included" | "included_filtered" | "excluded" | "unverified";

export type ExportDomainDeclaration = {
  domain: string;
  /** Stable name in the exported file. Never a Prisma model name. */
  publicName: string;
  prismaModel: string;
  state: ExportDomainState;
  /** Required when excluded: why the user receives nothing from this table. */
  exclusionReason?: string;
  /** Required when included_filtered: what was held back, and why. */
  withheldReason?: string;
};

export const EXPORT_DOMAIN_DECLARATIONS: ExportDomainDeclaration[] = [
  { domain: "mcpOAuthFlow", publicName: "plugin_authorizations", prismaModel: "McpOAuthFlow", state: "included_filtered",
    withheldReason: "OAuth state hashes, PKCE verifiers, tokens, client credentials and callback URLs are withheld." },
  { domain: "mcpConnection", publicName: "plugin_connections", prismaModel: "McpConnection", state: "included_filtered",
    withheldReason: "Authentication credentials, remote schemas, policy digests and execution leases are withheld." },
  { domain: "mcpCustomServer", publicName: "plugin_custom_servers", prismaModel: "McpCustomServer", state: "included_filtered",
    withheldReason: "OAuth endpoints discovered from the server's public metadata at registration are withheld; the URL, name and authentication type are included." },
  { domain: "mcpInvocation", publicName: "plugin_actions", prismaModel: "McpInvocation", state: "included_filtered",
    withheldReason: "Encryption envelopes and internal version fences are withheld. Unexpired pending arguments are decrypted for their owner; terminal arguments are erased." },
  {domain:"codeTaskReservation",publicName:"code_credit_usage",prismaModel:"CodeTaskReservation",state:"included_filtered",
    withheldReason:"Provider cost basis, pricing snapshots, idempotency digests and internal lease data are withheld."},
  // Desktop cloud execution (docs/ops/desktop-cloud-execution.md).
  {domain:"codeCloudJob",publicName:"code_cloud_tasks",prismaModel:"CodeCloudJob",state:"included_filtered",
    withheldReason:"The task's instruction, models, credit cap, state, progress lines, summary and times are included. Withheld: the runner's claim token digest and runner name, the storage keys and digests of the uploaded repository snapshot and the patch, the catalogue hash and the reservation link (the credits are in code_credit_usage). The patch itself is offered in Desktop until the task is removed seven days after it ends."},
  // --- wholly the user's own data ------------------------------------------
  { domain: "userSettings", publicName: "settings", prismaModel: "UserSettings", state: "included" },
  {
    domain: "userMemorySettings",
    publicName: "memory_settings",
    prismaModel: "UserMemorySettings",
    state: "included",
  },
  // The owner's own words and chosen answer style, wholly theirs.
  {
    domain: "userPersonalization",
    publicName: "personal_instructions",
    prismaModel: "UserPersonalization",
    state: "included",
  },
  // The account's GA4 User-ID and when it was created: an identifier held
  // about the person, so they are told it exists
  // (docs/policy/marketing-automation.md §10.2).
  { domain: "analyticsUserId", publicName: "analytics_user_id", prismaModel: "Ga4UserId", state: "included" },
  { domain: "conversation", publicName: "conversations", prismaModel: "Conversation", state: "included" },
  {
    domain: "conversationProject",
    publicName: "projects",
    prismaModel: "ConversationProject",
    state: "included",
  },
  { domain: "memoryItem", publicName: "memories", prismaModel: "MemoryItem", state: "included" },
  // Owner-only receipts of the project sources an answer was given (refs and
  // titles, never source text).
  {
    domain: "projectAnswerReceipt",
    publicName: "project_answer_sources",
    prismaModel: "ProjectAnswerReceipt",
    state: "included",
  },
  {
    domain: "creditPurchase",
    publicName: "credit_purchases",
    prismaModel: "CreditPurchase",
    state: "included",
  },
  { domain: "feedback", publicName: "feedback", prismaModel: "Feedback", state: "included" },
  // The user's own verdicts on individual AI Review claims. Wholly theirs: a
  // closed verdict, the section it was about, and when. The derived item id is
  // included because without it a row says "you marked something unclear" and
  // names nothing.
  {
    domain: "comparisonReviewItemFeedback",
    publicName: "ai_review_item_feedback",
    prismaModel: "ComparisonReviewItemFeedback",
    state: "included",
  },
  // The person's thumbs up or down on an answer, its optional closed reason,
  // and the model that answered -- which they could see on the answer.
  {
    domain: "chatAnswerRating",
    publicName: "answer_ratings",
    prismaModel: "ChatAnswerRating",
    state: "included",
  },
  // Registered on 2026-08-27 having escaped the sweep entirely: both carry
  // actorUserId but no User relation. "unverified" is the honest state -- what
  // the export should do with a child row of an anonymised parent has not been
  // decided, and claiming "excluded" would assert a decision nobody made.
  {
    domain: "feedbackLifecycleEvent",
    publicName: "feedback_lifecycle_events",
    prismaModel: "FeedbackLifecycleEvent",
    state: "unverified",
  },
  {
    domain: "refundRequestTimelineEvent",
    publicName: "refund_request_timeline_events",
    prismaModel: "RefundRequestTimelineEvent",
    state: "unverified",
  },
  {
    domain: "amuxResourcePolicy",
    publicName: "amux_resource_policies",
    prismaModel: "AmuxResourcePolicy",
    state: "unverified",
  },
  {
    domain: "amuxHumanEscalation",
    publicName: "amux_human_escalations",
    prismaModel: "AmuxHumanEscalation",
    state: "unverified",
  },
  {
    domain: "privacyRequest",
    publicName: "privacy_requests",
    prismaModel: "PrivacyRequest",
    state: "included",
  },
  {
    domain: "emailPreference",
    publicName: "email_preferences",
    prismaModel: "EmailPreference",
    state: "included",
  },
  {
    domain: "emailPreferenceTransition",
    publicName: "email_preference_changes",
    prismaModel: "EmailPreferenceTransition",
    state: "included",
  },

  // --- the user's data mixed with Tomverse's internals ----------------------
  {
    domain: "modelMigrationRecord",
    publicName: "model_changes",
    prismaModel: "ModelMigrationRecord",
    state: "included_filtered",
    withheldReason:
      "Which of their stored model settings an approved retirement moved, from what to what, and when. Held back: the operator's email and the internal ticket that authorised the run, and the lifecycle work item the run belonged to. The person is entitled to know we changed their model and what it held before, not to the staff identity behind an internal decision or to the queue row that tracked it.",
  },
  {
    domain: "consentRecord",
    publicName: "email_consent_history",
    prismaModel: "ConsentRecord",
    state: "included_filtered",
    withheldReason:
      "When they agreed to what, on which policy version, and how it was captured -- returned in full. Held back: ipHash and userAgentHash, which are salted digests kept to prove a consent event happened and are not readable by the person they describe, and the evidence blob, which holds the consent wording's hash and an internal screen identifier rather than anything they wrote.",
  },
  {
    domain: "adminActionApproval",
    publicName: "admin_action_approval",
    prismaModel: "AdminActionApproval",
    state: "unverified",
  },
  {
    domain: "adminAlertPolicy",
    publicName: "admin_alert_policy",
    prismaModel: "AdminAlertPolicy",
    state: "unverified",
  },
  {
    domain: "adminNotificationLog",
    publicName: "admin_notification_log",
    prismaModel: "AdminNotificationLog",
    state: "unverified",
  },
  {
    domain: "adminOperationReport",
    publicName: "admin_operation_report",
    prismaModel: "AdminOperationReport",
    state: "unverified",
  },
  {
    domain: "adminOperationalCheckpoint",
    publicName: "admin_operational_checkpoint",
    prismaModel: "AdminOperationalCheckpoint",
    state: "unverified",
  },
  {
    domain: "adminProviderIncident",
    publicName: "admin_provider_incident",
    prismaModel: "AdminProviderIncident",
    state: "unverified",
  },
  {
    domain: "adminRetentionRun",
    publicName: "admin_retention_run",
    prismaModel: "AdminRetentionRun",
    state: "unverified",
  },
  {
    domain: "adminSlackTemplate",
    publicName: "admin_slack_template",
    prismaModel: "AdminSlackTemplate",
    state: "unverified",
  },
  {
    domain: "emailCampaign",
    publicName: "email_campaign",
    prismaModel: "EmailCampaign",
    state: "unverified",
  },
  {
    domain: "emailCampaignAttestation",
    publicName: "email_campaign_attestation",
    prismaModel: "EmailCampaignAttestation",
    state: "unverified",
  },
  {
    domain: "emailLoginAttempt",
    publicName: "email_login_attempt",
    prismaModel: "EmailLoginAttempt",
    state: "unverified",
  },
  {
    domain: "signupConsentAttempt",
    publicName: "signup_consent_attempt",
    prismaModel: "SignupConsentAttempt",
    state: "unverified",
  },
  {
    domain: "emailPolicyVersion",
    publicName: "email_policy_version",
    prismaModel: "EmailPolicyVersion",
    state: "unverified",
  },
  {
    domain: "infrastructureCreditConfig",
    publicName: "infrastructure_credit_config",
    prismaModel: "InfrastructureCreditConfig",
    state: "unverified",
  },
  {
    domain: "modelLifecycleWorkItem",
    publicName: "model_lifecycle_work_item",
    prismaModel: "ModelLifecycleWorkItem",
    state: "unverified",
  },
  {
    domain: "modelLifecycleWorkItemEvent",
    publicName: "model_lifecycle_work_item_event",
    prismaModel: "ModelLifecycleWorkItemEvent",
    state: "unverified",
  },
  {
    domain: "modelRegistryEntry",
    publicName: "model_registry_entry",
    prismaModel: "ModelRegistryEntry",
    state: "unverified",
  },
  {
    domain: "modelCatalogEntry",
    publicName: "model_catalog_entry",
    prismaModel: "ModelCatalogEntry",
    state: "unverified",
  },
  {
    domain: "modelCatalogPriceRevision",
    publicName: "model_catalog_price_revision",
    prismaModel: "ModelCatalogPriceRevision",
    state: "unverified",
  },
  {
    domain: "imageModelBillingTerms",
    publicName: "image_model_billing_terms",
    prismaModel: "ImageModelBillingTerms",
    state: "unverified",
  },
  {
    domain: "imageBillingMeasurement",
    publicName: "image_billing_measurement",
    prismaModel: "ImageBillingMeasurement",
    state: "unverified",
  },
  {
    domain: "codingProviderTerms",
    publicName: "coding_provider_terms",
    prismaModel: "CodingProviderTerms",
    state: "unverified",
  },
  {
    domain: "providerBillingConfig",
    publicName: "provider_billing_config",
    prismaModel: "ProviderBillingConfig",
    state: "unverified",
  },
  {
    domain: "providerCreditConfig",
    publicName: "provider_credit_config",
    prismaModel: "ProviderCreditConfig",
    state: "unverified",
  },
  {
    domain: "providerHealthCheck",
    publicName: "provider_health_check",
    prismaModel: "ProviderHealthCheck",
    state: "unverified",
  },
  {
    domain: "stripeWebhookEventLog",
    publicName: "stripe_webhook_event_log",
    prismaModel: "StripeWebhookEventLog",
    state: "unverified",
  },
  {
    domain: "templateVersion",
    publicName: "template_version",
    prismaModel: "TemplateVersion",
    state: "unverified",
  },
  {
    domain: "suppressionCause",
    publicName: "email_suppression_causes",
    prismaModel: "SuppressionCause",
    state: "unverified",
  },
  {
    domain: "suppressionEntry",
    publicName: "email_suppression_entries",
    prismaModel: "SuppressionEntry",
    state: "unverified",
  },
  {
    domain: "emailSendApproval",
    publicName: "email_send_approvals",
    prismaModel: "EmailSendApproval",
    state: "excluded",
    exclusionReason:
      "An owner's decision to send without a legal basis, or to not perform a display duty. The subject of the row is the person who approved it, not the account asking for their data, so returning it would hand one account another person's identity and reasoning. Where an account was inside what was approved, that fact is returned under email_send_approval_membership with the approval's type, scope and dates.",
  },
  {
    domain: "emailSendApprovalRevocation",
    publicName: "email_send_approval_revocations",
    prismaModel: "EmailSendApprovalRevocation",
    state: "excluded",
    exclusionReason:
      "Withdrawal of an approval, carrying the identity of the person who withdrew it. Excluded for the same reason as the approval: its subject is an operator. An account reaches the withdrawal through its own membership row, which reports whether the approval covering it was revoked and when.",
  },
  {
    domain: "emailPermissionEvent",
    publicName: "email_permission_events",
    prismaModel: "EmailPermissionEvent",
    state: "included_filtered",
    withheldReason:
      "The facts other than consent that a sending basis rests on: when a notice was shown to them, when they objected, and when a relationship of ours with them began or ended -- returned with what kind of fact it was, what it was about, when it happened and where it was captured. Also returned: the policy version the fact was recorded under, without which a fact read a year later cannot be placed against the rules that applied then. Held back: the evidence blob, which holds a hash of the notice wording and an internal screen identifier rather than anything they wrote, and the writer key that makes a retried write idempotent, which is an internal handle.",
  },
  {
    domain: "emailSendApprovalMember",
    publicName: "email_send_approval_membership",
    prismaModel: "EmailSendApprovalMember",
    state: "included_filtered",
    withheldReason:
      "That an approved send covered their account, and the date the two-year confirmation notice counts from for them. Held back: the digest of their address at approval time, which is a salted-free SHA-256 kept so a send can be refused to a mailbox the approval was not about and is not readable by them, and the approval id, which is a handle onto a decision whose subject is the person who approved it rather than them.",
  },
  {
    domain: "emailPermissionDecision",
    publicName: "email_permission_decisions",
    prismaModel: "EmailPermissionDecision",
    state: "included_filtered",
    withheldReason:
      "Why each message to them was or was not permitted: which authorities were applied, how each ended, what refused it, and whether an override was used. Also returned: when suppression was last read for the message and when it was handed to the provider, because the gap between them is what a complaint about a late or unwanted send is usually about. Held back: the delivery and approval ids and the display contract hashes, which are internal handles onto a send and onto somebody else's decision, and the normalisation version, which describes how we compared their address rather than anything about them.",
  },
  {
    domain: "emailCampaignRecipient",
    publicName: "email_campaign_audience",
    prismaModel: "EmailCampaignRecipient",
    state: "included_filtered",
    withheldReason:
      "Which announcement audiences they were part of, and -- when nothing was sent -- why: no address, a suppression, a plan the replacement model does not reach, or that they had already changed the setting the notice was about. Held back: the campaign and wave ids and the delivery id, which are internal handles onto the send rather than facts about them, and the malformed flag, which describes a stored value this system could not read rather than anything they did.",
  },
  {
    domain: "emailDelivery",
    publicName: "email_deliveries",
    prismaModel: "EmailDelivery",
    state: "included_filtered",
    withheldReason:
      "Which messages went to them, when, in what language, and whether each arrived. Held back: the provider's message id, the idempotency key, the rendered-body HMAC and its key version, the template and policy version ids, and the error classification -- delivery machinery that says nothing about them and, in the hash's case, is a keyed value that must not travel with the body it covers. The credential lane never carries a rendered-data snapshot at all.",
  },
  {
    domain: "user",
    publicName: "profile",
    prismaModel: "User",
    state: "included_filtered",
    withheldReason:
      "The user's own profile, plan and subscription state. Tomverse's internal signals about them are withheld: the billing risk status and reason, the security incident note, the suspension and AI-restriction reasons and the operator identities behind them, the credit debt balance, and the Stripe customer, subscription and price identifiers.",
  },
  {
    domain: "account",
    publicName: "linked_accounts",
    prismaModel: "Account",
    state: "included_filtered",
    withheldReason:
      "Which providers are linked, and when, is the user's own record. The access, refresh and ID tokens and the OAuth session state are withheld: exporting them would hand out live credentials for the user's Google, Microsoft or Apple account, making the export file itself a credential.",
  },
  {
    domain: "session",
    publicName: "active_sessions",
    prismaModel: "Session",
    state: "included_filtered",
    withheldReason:
      "When a session was created and when it expires is the user's own record. The session token is withheld, because a copy of it is a usable session.",
  },
  {
    domain: "accountDataExportRequest",
    publicName: "data_export_history",
    prismaModel: "AccountDataExportRequest",
    state: "included_filtered",
    withheldReason:
      "When the user requested a download of this file, whether it was collected, and how large it was. The token hash is withheld because it is the credential for that download, and the hashed request context is withheld because it is a pseudonymous identifier for the device rather than a record the user wrote.",
  },
  {
    domain: "billingTransaction",
    publicName: "payments",
    prismaModel: "BillingTransaction",
    state: "included_filtered",
    withheldReason:
      "What the user paid, in what currency and when. Internal risk and reconciliation fields, and the raw Stripe object identifiers, are withheld.",
  },
  {
    domain: "chatCreditReservation",
    publicName: "chat_credit_usage",
    prismaModel: "ChatCreditReservation",
    state: "included_filtered",
    withheldReason:
      "The model, outcome, credits charged and timings are the user's own usage record. Tomverse's provider cost basis -- pricingSnapshot, the micro-USD cost fields, provider request identifiers and internal error text -- is withheld.",
  },
  {
    domain: "chatComposerDraft",
    publicName: "chat_composer_drafts",
    prismaModel: "ChatComposerDraft",
    state: "included_filtered",
    withheldReason:
      "The unsent draft text, scope, revision and timestamps are the user's own data. For a stored conversation the exported scopeKey is that conversation id; only the duplicate conversationId foreign-key column and internal row id are withheld. The ordered opaque attachment handles are also withheld because they are storage protocol identifiers rather than attachment content. Attachments remain covered by their existing data domain and lifecycle.",
  },
  {
    domain: "chatResponseAttempt",
    publicName: "chat_response_attempts",
    prismaModel: "ChatResponseAttempt",
    state: "included_filtered",
    withheldReason:
      "The visible partial response, model and provider attribution, status, revision and terminal metadata are the user's recovery record. Held back: the request fingerprint and the worker owner and lease fields, which are concurrency and execution internals rather than user content.",
  },
  // What the account asked to be run on a schedule: the question, model,
  // schedule, state and the per-run credits it approved.
  { domain: "scheduledTask", publicName: "scheduled_tasks", prismaModel: "ScheduledTask", state: "included" },
  // Prompts the account saved under a name to reuse in the composer.
  { domain: "savedPrompt", publicName: "saved_prompts", prismaModel: "SavedPrompt", state: "included" },
  {
    domain: "scheduledTaskRun",
    publicName: "scheduled_task_runs",
    prismaModel: "ScheduledTaskRun",
    state: "included_filtered",
    withheldReason:
      "When each occurrence ran, how it ended, the conversation it answered into and the credits it reserved and was charged are included. The run id, the one-in-flight slot, the lease, the derived message identities and the internal credit reservation id are execution internals and are withheld.",
  },
  {
    domain: "researchPreviewRun",
    publicName: "research_preview_runs",
    prismaModel: "ResearchPreviewRun",
    state: "included_filtered",
    withheldReason:
      "The conversation and answer identities, selected model, lifecycle status, bounded step/search/read counts and timestamps are included. For engine v2 runs the owner's brief manifest (source references, never private text), plan revisions, report revisions with claims, the approved credit total and source metadata are included too. The private restart checkpoint, raw page and evidence text, provider/API binding, reservation and funding segments, leases, digests, settlement usage and internal error fields are withheld.",
  },
  {
    domain: "promptRefinerChatScope", publicName: "prompt_refiner_scopes",
    prismaModel: "PromptRefinerChatScope", state: "included_filtered",
    withheldReason: "The mounted surface and epoch are exported. Internal scope, mount and owner identifiers are withheld execution protocol keys.",
  },
  {
    domain: "promptRefinerChatSuggestion", publicName: "prompt_refiner_suggestions",
    prismaModel: "PromptRefinerChatSuggestion", state: "included_filtered",
    withheldReason: "The transient source and proposal, mode, state, decision and timestamps are exported. Terminal bodies are purged. Internal binding, request and source identifiers are withheld execution protocol keys.",
  },
  {
    domain: "promptRefinerProductAttempt", publicName: "prompt_refiner_preparations",
    prismaModel: "PromptRefinerProductAttempt", state: "included_filtered",
    withheldReason: "The preparation mode, state, draft revision, epoch and timestamps are exported. Internal owner, scope, draft, conversation, suggestion and request identifiers are withheld execution protocol keys. This contains no prompt, attachment or cost basis.",
  },
  {
    domain: "imageCreditReservation",
    publicName: "image_credit_usage",
    prismaModel: "ImageCreditReservation",
    state: "included_filtered",
    withheldReason: "Same provider cost basis as chat_credit_usage.",
  },
  {
    domain: "memoryExtractionCreditReservation",
    publicName: "memory_extraction_credit_usage",
    prismaModel: "MemoryExtractionCreditReservation",
    state: "included_filtered",
    withheldReason: "Same provider cost basis as chat_credit_usage.",
  },

  {
    domain: "externalImport",
    publicName: "imports",
    prismaModel: "ExternalImport",
    state: "included_filtered",
    withheldReason:
      "Which provider was imported, how it ended, how much it carried and when. The machinery that produced it is withheld: parser and digest versions, the content digests, the batch protocol's sequence numbers and idempotency key, and the client fingerprint -- a pseudonymous device identifier rather than anything the user wrote.",
  },
  {
    domain: "externalConversation",
    publicName: "imported_conversations",
    prismaModel: "ExternalConversation",
    state: "included_filtered",
    withheldReason:
      "The conversations the user imported, with their titles, source timestamps and counts. Integrity digests are withheld as internals, and the snapshot lock password is withheld because a copy of it is an offline attack on the one secret this table holds. A conversation the owner has locked is reduced to existence metadata -- that it exists, that it is locked, and when it arrived -- because an export is a document that leaves the account, where a title outlives the lock (policy §13.2).",
  },
  {
    domain: "conversationContinuationBridge",
    publicName: "continued_conversations",
    prismaModel: "ConversationContinuationBridge",
    state: "included_filtered",
    withheldReason:
      "Which Tomverse conversation was started from which imported one, the provider it came from, when the original was imported, how much of it the model was given as context, and whether the original has since been deleted. Withheld: the snapshot digest and its version, which identify a snapshot rather than describe it and are integrity internals like every other digest here, and the creation idempotency key, which is a protocol artefact of one click.",
  },
  {
    domain: "externalMessage",
    publicName: "imported_messages",
    prismaModel: "ExternalMessage",
    state: "included_filtered",
    withheldReason:
      "The messages of the imported conversations, in order. Content digests and the provider's own stable identifiers are withheld as internals, and the messages of a locked conversation are withheld entirely, for the same reason their conversation's title is.",
  },

  {
    domain: "assistantProfile",
    publicName: "assistant_profiles",
    prismaModel: "AssistantProfile",
    state: "included_filtered",
    withheldReason:
      "The profiles the user created: name, icon, description and when each was last changed. The pointer to the currently published version is withheld as an internal identifier -- the versions themselves are exported beside this, each carrying its own revision number, which is what a reader needs to tell them apart.",
  },
  {
    domain: "assistantProfileVersion",
    publicName: "assistant_profile_versions",
    prismaModel: "AssistantProfileVersion",
    state: "included_filtered",
    withheldReason:
      "Every published revision of every profile, with its instructions and the model, tool and memory choices it was published with. The knowledge manifest is withheld: it names files by internal id and digest, and the files themselves are exported as their own domain, so including it would add identifiers without adding anything the user wrote. The retrieval and prompt format versions are withheld as internals.",
  },

  {
    domain: "assistantKnowledgeFile",
    publicName: "assistant_knowledge_files",
    prismaModel: "AssistantKnowledgeFile",
    state: "included_filtered",
    withheldReason:
      "The knowledge files attached to each profile: name, media type, size, whether processing succeeded and when. The storage key is withheld because it is an internal object path, and the content digest as an internal. The text itself is exported as its chunks beside this.",
  },
  {
    domain: "assistantKnowledgeChunk",
    publicName: "assistant_knowledge_chunks",
    prismaModel: "AssistantKnowledgeChunk",
    state: "included_filtered",
    withheldReason:
      "The text of each knowledge file, in order, as the pieces retrieval actually reads. The derived search terms are withheld: they are an index over the same text rather than anything the user wrote, and a list of tokens beside the passage they came from is noise in a file somebody has to read.",
  },
  {
    domain: "assistantProfileImport",
    publicName: "assistant_profile_imports",
    prismaModel: "AssistantProfileImport",
    state: "included_filtered",
    withheldReason:
      "Where an imported assistant came from and what the person assembled before publishing it, including an import they abandoned -- that draft is still their words. The declared source name and address are exported as what the package or the person claimed rather than as anything verified. Withheld: the validator version and ingest path, the expected target revision and identity digest, the candidate and approved digests, and the published version's id, all internal identifiers of the same kind the profile and version exports already withhold.",
  },
  {
    domain: "assistantKnowledgeUploadReservation",
    publicName: "assistant_knowledge_upload_reservations",
    prismaModel: "AssistantKnowledgeUploadReservation",
    state: "excluded",
    exclusionReason:
      "Bookkeeping for an upload in progress. It holds nothing the user wrote -- an object key, whose owner claims it, and whether a finalize is currently in flight -- and the key is a storage path the policy forbids putting in any response. A successful upload deletes the row, so a completed import leaves none of these behind.",
  },

  // --- nothing in the row is the user's data --------------------------------
  {
    domain: "chatLimitDecisionEvent",
    publicName: "rate_limit_decisions",
    prismaModel: "ChatLimitDecisionEvent",
    state: "excluded",
    exclusionReason:
      "Internal enforcement telemetry: limit thresholds and cost estimates, with no content the user wrote. Anonymised on account deletion and purged on its own 90-day retention.",
  },
  {
    domain: "comparisonReviewRun",
    publicName: "ai_review_runs",
    prismaModel: "ComparisonReviewRun",
    state: "excluded",
    exclusionReason:
      "Internal reliability telemetry for AI Review: outcome, reviewer model ids, durations, token counts and quote counts, with no content the user wrote and no field one could be written into. The review the user actually saw is exported through the conversation itself. Anonymised on account deletion and purged on its own 90-day retention.",
  },
  // Records where the linked user is the operator who acted, not the person
  // the row is about. The subject is referenced by an untyped targetType and
  // targetId pair with no foreign key, so a subject access request cannot be
  // answered by joining -- it has to be answered by the manual PrivacyRequest
  // path, where the rights of the operator and of any third party named in the
  // text can actually be weighed.
  {
    domain: "adminAuditLog",
    publicName: "admin_actions",
    prismaModel: "AdminAuditLog",
    state: "excluded",
    exclusionReason:
      "A tamper-evident record of administrator action. Each entry names the operator and carries their address, IP and the internal action metadata, and entries can name third parties. A subject access request plausibly reaches entries about the requester, but automating that would publish the operator's identity, so it is answered through the manual PrivacyRequest path instead. Retained rather than deleted: the entry recording an account's suspension or deletion is the one most worth auditing.",
  },
  {
    domain: "amuxReviewDecision",
    publicName: "amux_review_decisions",
    prismaModel: "AmuxReviewDecision",
    state: "excluded",
    exclusionReason:
      "A content-free, immutable administrator decision ledger linked to the tamper-evident administrator audit record. It stores actor and proposal identifiers, digests and outcome but no review prose. Operator access requests are reviewed through the manual PrivacyRequest path under the approved Admin audit retention policy; automatic unified export could expose other operators or tasks.",
  },
  {
    domain: "promptRefinerReservationStage",
    publicName: "prompt_refiner_stage_approvals",
    prismaModel: "PromptRefinerReservationStage",
    state: "excluded",
    exclusionReason:
      "Content-free, immutable staging approval evidence. It contains only deployment/source digests, bounded cost and capacity, expiry, and the approving operator id; it never contains a customer id, prompt, output, credential, provider error, or model response. Operator access requests are handled through the manual PrivacyRequest path because the linked audit record is tamper-evident and retained.",
  },
  {
    domain: "promptRefinerVnextOneShotStage",
    publicName: "prompt_refiner_vnext_one_shot_stage_approvals",
    prismaModel: "PromptRefinerVnextOneShotStage",
    state: "excluded",
    exclusionReason:
      "Content-free one-shot stage evidence with immutable approval identities. It records exact source, deployment, manifest and bounded cost identities with the approving operator id, but no customer id, prompt, answer or provider prose. Operator access requests use the manual PrivacyRequest path because the linked audit entry is tamper-evident and retained.",
  },
  {
    domain: "promptRefinerShadowRun",
    publicName: "prompt_refiner_shadow_run_approvals",
    prismaModel: "PromptRefinerShadowRun",
    state: "excluded",
    exclusionReason:
      "Content-free, immutable staging run approval evidence. It contains deployment/source digests, bounded cost and capacity, lifecycle counters and the approving operator id, but no customer id, prompt, output, credential, provider response or error prose. Operator access requests remain on the manual PrivacyRequest path because the linked audit record is tamper-evident and retained.",
  },
  {
    domain: "amuxReconciliationRun",
    publicName: "amux_reconciliation_runs",
    prismaModel: "AmuxReconciliationRun",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one source reconciliation, not customer data. The actor id is the administrator who prepared the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxBoardPromotionApproval",
    publicName: "amux_board_promotion_approvals",
    prismaModel: "AmuxBoardPromotionApproval",
    state: "excluded",
    exclusionReason:
      "Operator approval evidence for a manual card promotion, not customer data. The actor id is the administrator who prepared the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxRecommendationSnapshot",
    publicName: "amux_recommendation_snapshots",
    prismaModel: "AmuxRecommendationSnapshot",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one recommendation snapshot, not customer data. The actor id is the administrator who prepared the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores digests and counts, not a customer prompt. A row the auto-promotion tick wrote carries the marker system:amux-auto-promoter instead of an administrator id. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxRecommendationDecision",
    publicName: "amux_recommendation_decisions",
    prismaModel: "AmuxRecommendationDecision",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one recommendation decision, not customer data. The actor id is the administrator who recorded the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a reason code and a review time, not free text and not a customer prompt. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxRecommendationAutoGrant",
    publicName: "amux_recommendation_auto_grants",
    prismaModel: "AmuxRecommendationAutoGrant",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one auto-promotion grant, not customer data. The actor id is the administrator who prepared the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxRecommendationAutoConsumption",
    publicName: "amux_recommendation_auto_consumptions",
    prismaModel: "AmuxRecommendationAutoConsumption",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one auto-promotion consumption, not customer data. The actor id is the administrator who recorded the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A row the auto-promotion tick wrote carries the marker system:amux-auto-promoter instead of an administrator id. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxRecommendationAutoHalt",
    publicName: "amux_recommendation_auto_halts",
    prismaModel: "AmuxRecommendationAutoHalt",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one auto-promotion halt, not customer data. The actor id is the administrator who recorded the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a violation code, not free text. A row the auto-promotion tick wrote carries the marker system:amux-auto-promoter instead of an administrator id. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxOrchestratorHalt",
    publicName: "amux_orchestrator_halts",
    prismaModel: "AmuxOrchestratorHalt",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one orchestrator halt, not customer data. The cleared-by id is the administrator who cleared the halt and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a closed reason code and identifiers, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxDecisionMakerSwitchEvent",
    publicName: "amux_decision_maker_switch_events",
    prismaModel: "AmuxDecisionMakerSwitchEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one AMUX Decision Maker switch change or latch, not customer data. The actor id is the administrator who set the switch and is intentionally not a User foreign key, so account deletion cannot rewrite it; a latch carries no person. The row stores a closed scope, value and reason code and identifiers, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxWorkerRegistryEvent",
    publicName: "amux_worker_registry_events",
    prismaModel: "AmuxWorkerRegistryEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one AMUX worker registry change, not customer data. The actor id is the owner who changed the registry and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a worker name, a closed class, role ceiling and desired state, and identifiers, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxWorkerCapabilityEvent",
    publicName: "amux_worker_capability_events",
    prismaModel: "AmuxWorkerCapabilityEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one AMUX worker capability change, not customer data. The actor id is the owner who recorded it and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a worker name, a model id, closed routing tags, tools and a v22 profile, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxCliModelLinkEvent",
    publicName: "amux_cli_model_link_events",
    prismaModel: "AmuxCliModelLinkEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one link from a worker CLI's model name to the Admin › Models entry that prices it, not customer data. The actor id is the owner who recorded it and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a CLI name, a CLI model name and a model id, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxTaskRecoveryInspectionRequest",
    publicName: "amux_v22_task_recovery_inspection_requests",
    prismaModel: "AmuxV22TaskRecoveryInspectionRequest",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one owner request to inspect or safely stop a prior AMUX attempt, not customer data. The requester id is the owner who asked and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores Task, attempt and worker identifiers, a closed request kind and digests, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxTaskRecoveryApproval",
    publicName: "amux_v22_task_recovery_approvals",
    prismaModel: "AmuxV22TaskRecoveryApproval",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one owner approval of a single capped AMUX recovery attempt, not customer data. The approver id is the owner who approved and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores identifiers, digests, a worker/model/route binding and a cost receipt of prices and ceilings, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxTaskRecoveryRiskAcceptance",
    publicName: "amux_v22_task_recovery_risk_acceptances",
    prismaModel: "AmuxV22TaskRecoveryRiskAcceptance",
    state: "excluded",
    exclusionReason:
      "Operator evidence that the owner accepted the unknown effects of the approved FIRST Task's prior attempt, not customer data. The accepter id is the owner and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores Task, attempt and evidence identifiers, fixed cost ceilings and digests, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxTaskRecoveryPreApproval",
    publicName: "amux_v22_task_recovery_pre_approvals",
    prismaModel: "AmuxV22TaskRecoveryPreApproval",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one owner's one-click consent to a single capped AMUX recovery attempt, not customer data. The requester id is the owner and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores Task, attempt and inspection identifiers, a server-computed cost ceiling, digests and an expiry, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxAttemptUsageAcceptance",
    publicName: "amux_v22_attempt_usage_acceptances",
    prismaModel: "AmuxV22AttemptUsageAcceptance",
    state: "excluded",
    exclusionReason:
      "Operator evidence that the owner accepted one ended AMUX attempt's CLI usage as unknown, not customer data. The accepter id is the owner and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores Task, attempt and audit identifiers and a closed source, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxWorkerLatchEvent",
    publicName: "amux_worker_latch_events",
    prismaModel: "AmuxWorkerLatchEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one AMUX worker automatic stop latch event, not customer data. A release names the administrator who released it, intentionally not a User foreign key; an opening names no person. The row stores a worker name, a closed event and actor kind, and identifiers, not free text. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxDecisionMakerBody",
    publicName: "amux_decision_maker_bodies",
    prismaModel: "AmuxDecisionMakerBody",
    state: "excluded",
    exclusionReason:
      "An operational record of the AMUX Decision Maker (docs/policy/amux-decision-maker.md section 10): worker-written question cards, DM answers and the operator's edits. The table has no account key, so no row can be attributed to an account for a per-account export; a person's request to see or erase their data is handled by an operator searching the bodies, and section 10's privacy erase removes them under a person's audit. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxDecisionMakerRetentionEvent",
    publicName: "amux_decision_maker_retention_events",
    prismaModel: "AmuxDecisionMakerRetentionEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one AMUX Decision Maker legal hold or its release, or the system's retention start when a request closes, not customer data. The actor id is the administrator who set or released the hold and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a closed kind, a key period and identifiers, not a body. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxDecisionMakerJudgment",
    publicName: "amux_decision_maker_judgments",
    prismaModel: "AmuxDecisionMakerJudgment",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one AMUX Decision Maker judgment -- a person's confirmation, edited confirmation or rejection of a proposal and the declaration accuracy they recorded -- not customer data. The actor id is the administrator who judged and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores closed codes, keyed digests and identifiers, never the answer. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxDecisionMakerDeliveryEvent",
    publicName: "amux_decision_maker_delivery_events",
    prismaModel: "AmuxDecisionMakerDeliveryEvent",
    state: "excluded",
    exclusionReason:
      "Operator evidence for the delivery of one confirmed AMUX Decision Maker answer, not customer data. The actor id, on a resolution only, is the administrator who checked an unknown delivery and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores a closed kind and outcome and identifiers, not the answer. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxIdeaFrontierModelApproval",
    publicName: "amux_idea_frontier_model_approvals",
    prismaModel: "AmuxIdeaFrontierModelApproval",
    state: "unverified",
  },
  {
    domain: "amuxIdeaAnalysisBudgetSetting",
    publicName: "amux_idea_analysis_budget_settings",
    prismaModel: "AmuxIdeaAnalysisBudgetSetting",
    state: "unverified",
  },
  {
    domain: "amuxIdeaOperatingScopeSetting",
    publicName: "amux_idea_operating_scope_settings",
    prismaModel: "AmuxIdeaOperatingScopeSetting",
    state: "unverified",
  },
  {
    domain: "amuxIdeaAnalysisPriceVersion",
    publicName: "amux_idea_analysis_price_versions",
    prismaModel: "AmuxIdeaAnalysisPriceVersion",
    state: "unverified",
  },
  {
    domain: "amuxTaskCostCatalogApproval",
    publicName: "amux_v4_task_cost_catalog_approvals",
    prismaModel: "AmuxV4TaskCostCatalogApproval",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSubmission",
    publicName: "amux_idea_submissions",
    prismaModel: "AmuxIdeaSubmission",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSessionAnalysisReservation",
    publicName: "amux_idea_session_analysis_reservations",
    prismaModel: "AmuxIdeaSessionAnalysisReservation",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSessionAnalysisBudgetClaim",
    publicName: "amux_idea_session_analysis_budget_claims",
    prismaModel: "AmuxIdeaSessionAnalysisBudgetClaim",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSessionAnalysisResult",
    publicName: "amux_idea_session_analysis_results",
    prismaModel: "AmuxIdeaSessionAnalysisResult",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSessionPlanRefusal",
    publicName: "amux_idea_session_plan_refusals",
    prismaModel: "AmuxIdeaSessionPlanRefusal",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSessionResultOrphanKeyRetirement",
    publicName: "amux_idea_session_result_orphan_key_retirements",
    prismaModel: "AmuxIdeaSessionResultOrphanKeyRetirement",
    state: "unverified",
  },
  {
    domain: "amuxIdeaLaneAttempt",
    publicName: "amux_idea_lane_attempt",
    prismaModel: "AmuxIdeaLaneAttempt",
    state: "unverified",
  },
  {
    domain: "amuxIdeaCardCloseQuestion",
    publicName: "amux_idea_card_close_questions",
    prismaModel: "AmuxIdeaCardCloseQuestion",
    state: "unverified",
  },
  {
    domain: "amuxIdeaTrackedCheckoutEvidence",
    publicName: "amux_idea_tracked_checkout_evidence",
    prismaModel: "AmuxIdeaTrackedCheckoutEvidence",
    state: "unverified",
  },
  {
    domain: "amuxIdeaTrackedCheckoutReadManifest",
    publicName: "amux_idea_tracked_checkout_read_manifests",
    prismaModel: "AmuxIdeaTrackedCheckoutReadManifest",
    state: "unverified",
  },
  {
    domain: "amuxIdeaReadManifestKeyIntent",
    publicName: "amux_idea_read_manifest_key_intents",
    prismaModel: "AmuxIdeaReadManifestKeyIntent",
    state: "unverified",
  },
  {
    domain: "amuxIdeaAnalysisChunk",
    publicName: "amux_idea_analysis_chunks",
    prismaModel: "AmuxIdeaAnalysisChunk",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSourcePlanRevision",
    publicName: "amux_idea_source_plan_revisions",
    prismaModel: "AmuxIdeaSourcePlanRevision",
    state: "unverified",
  },
  {
    domain: "amuxIdeaDraftUnit",
    publicName: "amux_idea_draft_units",
    prismaModel: "AmuxIdeaDraftUnit",
    state: "unverified",
  },
  {
    domain: "amuxIdeaDerivationGroup",
    publicName: "amux_idea_derivation_groups",
    prismaModel: "AmuxIdeaDerivationGroup",
    state: "unverified",
  },
  {
    domain: "amuxIdeaUnitDecision",
    publicName: "amux_idea_unit_decisions",
    prismaModel: "AmuxIdeaUnitDecision",
    state: "unverified",
  },
  {
    domain: "amuxIdeaRegistrationRefusal",
    publicName: "amux_idea_registration_refusals",
    prismaModel: "AmuxIdeaRegistrationRefusal",
    state: "unverified",
  },
  {
    domain: "amuxIdeaSourceScopeApproval",
    publicName: "amux_idea_source_scope_approvals",
    prismaModel: "AmuxIdeaSourceScopeApproval",
    state: "unverified",
  },
  {
    domain: "amuxIdeaTransferPreview",
    publicName: "amux_idea_transfer_previews",
    prismaModel: "AmuxIdeaTransferPreview",
    state: "unverified",
  },
  {
    domain: "amuxIdeaContentKeyRetirement",
    publicName: "amux_idea_content_key_retirements",
    prismaModel: "AmuxIdeaContentKeyRetirement",
    state: "unverified",
  },
  {
    domain: "amuxTaskResult",
    publicName: "amux_v22_task_results",
    prismaModel: "AmuxV22TaskResult",
    state: "unverified",
  },
  {
    domain: "amuxTaskOwnerQuestion",
    publicName: "amux_v22_task_owner_questions",
    prismaModel: "AmuxV22TaskQuestion",
    state: "unverified",
  },
  {
    domain: "amuxTaskPatch",
    publicName: "amux_v22_task_patches",
    prismaModel: "AmuxV22TaskPatch",
    state: "unverified",
  },
  {
    domain: "amuxTaskChangedPaths",
    publicName: "amux_v22_task_changed_paths",
    prismaModel: "AmuxV22TaskChangedPaths",
    state: "unverified",
  },
  {
    domain: "amuxReviewFindings",
    publicName: "amux_v52_review_findings",
    prismaModel: "AmuxV52ReviewFindings",
    state: "unverified",
  },
  {
    domain: "amuxIdeaRetentionHold",
    publicName: "amux_idea_retention_holds",
    prismaModel: "AmuxIdeaRetentionHold",
    state: "unverified",
  },
  {
    domain: "amuxPortfolioAssessment",
    publicName: "amux_portfolio_assessments",
    prismaModel: "AmuxPortfolioAssessment",
    state: "unverified",
  },
  {
    domain: "amuxPortfolioScoreSnapshot",
    publicName: "amux_portfolio_score_snapshots",
    prismaModel: "AmuxPortfolioScoreSnapshot",
    state: "unverified",
  },
  {
    domain: "amuxPromotionControl",
    publicName: "amux_v22_promotion_controls",
    prismaModel: "AmuxV22PromotionControl",
    state: "unverified",
  },
  {
    domain: "amuxWorkerLaneDecision",
    publicName: "amux_v22_lane_decisions",
    prismaModel: "AmuxV22LaneDecision",
    state: "unverified",
  },
  {
    domain: "amuxPortfolioNode",
    publicName: "amux_portfolio_nodes",
    prismaModel: "AmuxPortfolioNode",
    state: "unverified",
  },
  {
    domain: "amuxIntakeDraft",
    publicName: "amux_intake_drafts",
    prismaModel: "AmuxIntakeDraft",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one explicit intake draft, not customer data. The actor id is the administrator and is intentionally not a User foreign key, so account deletion cannot rewrite it. Proposal text is absent. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxIntakeApproval",
    publicName: "amux_intake_approvals",
    prismaModel: "AmuxIntakeApproval",
    state: "excluded",
    exclusionReason:
      "Operator approval evidence for one explicit intake registration, not customer data. The actor id is the administrator who consumed the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxLocalIntakeNormalized",
    publicName: "amux_local_intake_normalized",
    prismaModel: "AmuxLocalIntakeNormalized",
    state: "excluded",
    exclusionReason:
      "Operator evidence for one local-agent intake card the administrator confirmed, not customer data. The actor id is the administrator and is intentionally not a User foreign key, so account deletion cannot rewrite it. The row stores the bounded normalized analysis and digests. Raw operator input and the model transcript are absent. A customer export receives nothing from this table.",
  },
  {
    domain: "amuxLocalIntakeApproval",
    publicName: "amux_local_intake_approvals",
    prismaModel: "AmuxLocalIntakeApproval",
    state: "excluded",
    exclusionReason:
      "Operator approval evidence for one local intake registration, not customer data. The actor id is the administrator who consumed the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
  {
    domain: "adminNote",
    publicName: "admin_notes",
    prismaModel: "AdminNote",
    state: "excluded",
    exclusionReason:
      "Free text written by staff, which can name the operator and third parties as readily as the subject. Redacting free text cannot be automated safely, so a request for notes about a requester is answered through the manual PrivacyRequest path. Notes about a user are deleted with that user's account.",
  },
  {
    domain: "modelOverride",
    publicName: "model_overrides",
    prismaModel: "ModelOverride",
    state: "excluded",
    exclusionReason:
      "Global per-model configuration keyed by modelId, not anybody's setting. It carries a user link only because the operator who last changed it is stamped on it.",
  },

  {
    domain: "routingAttempt",
    publicName: "routing_attempts",
    prismaModel: "RoutingAttempt",
    state: "excluded",
    exclusionReason:
      "The per-attempt half of the routing record: which model was tried, whether it reached a provider, and how it ended. Operational reliability data about Tomverse's own infrastructure, holding nothing the user wrote. Deleted with the account.",
  },
  {
    domain: "routingCandidateVerdict",
    publicName: "routing_candidate_verdicts",
    prismaModel: "RoutingCandidateVerdict",
    state: "excluded",
    exclusionReason:
      "Which models the Router considered for one turn and why each was ruled out. Operational routing data about Tomverse\u2019s own decision, from a closed list of reasons the database enforces \u2014 no prompt, no answer, no free text. The turn itself is in the conversation the export already carries in full. Deleted with the account.",
  },
  {
    domain: "deploymentCacheAffinity",
    publicName: "deployment_cache_affinity",
    prismaModel: "DeploymentCacheAffinity",
    state: "excluded",
    exclusionReason:
      "Which placement a conversation\u2019s turns last went to, and when. Infrastructure routing state, held so a later turn can return to the placement holding its prefix; it carries no digest of that prefix and nothing else the person wrote. Deleted with the account.",
  },
  {
    domain: "endpointResidencyApproval",
    publicName: "endpoint_residency_approvals",
    prismaModel: "EndpointResidencyApproval",
    state: "excluded",
    exclusionReason:
      "A named person’s decision that a provider endpoint may receive personal data, and which recipients and regions that covers. The subject of the row is the approver, not any exporting account, and the approval is about an endpoint rather than about the person asking. Retained under legal hold: under APP 8 the disclosure is Tomverse’s to account for.",
  },
  {
    domain: "routingIdentityManifest",
    publicName: "routing_identity_manifests",
    prismaModel: "RoutingIdentityManifest",
    state: "excluded",
    exclusionReason:
      "Who published one version of the routing identity configuration, and when. Infrastructure — placements, endpoints and the approvals they run under — with nothing an account wrote. The subject is the publisher, not the exporter.",
  },
  {
    domain: "routingSnapshotCeilingApproval",
    publicName: "routing_snapshot_ceiling_approvals",
    prismaModel: "RoutingSnapshotCeilingApproval",
    state: "excluded",
    exclusionReason:
      "Who approved the largest routing snapshot Tomverse may publish, and when. A limit on infrastructure whose subject is the approver, not the exporting account, and which holds nothing an account wrote. Retained under legal hold.",
  },
  {
    domain: "credentialBinding",
    publicName: "credential_bindings",
    prismaModel: "CredentialBinding",
    state: "excluded",
    exclusionReason:
      "Which credential authorises a call and who is billed for it. A BYOK binding names where the customer’s key is kept, never the key itself, and the rest is Tomverse’s own billing wiring. Nothing here is content the person wrote, and returning a reference to their own secret store would be handing back a pointer they already hold. Deleted with the account.",
  },
  {
    domain: "quotaScope",
    publicName: "quota_scopes",
    prismaModel: "QuotaScope",
    state: "excluded",
    exclusionReason:
      "What a capacity limit is counted against, and how much room is left. Counters, windows and a scope kind — operational rate-limit state about Tomverse’s own infrastructure, holding nothing the user wrote. Deleted with the account.",
  },
  {
    domain: "contextManifest",
    publicName: "context_manifests",
    prismaModel: "ContextManifest",
    state: "excluded",
    exclusionReason:
      "The immutable proof of what one attempt sent to a provider: source references, versions, hashes and token counts. Deliberately not a copy of the prompt -- the policy forbids duplicating it here -- so there is no content of the user's to return, and the source references point at their conversations, which the export already carries in full. Deleted with the account.",
  },
  {
    domain: "chatContextBundleConsumption",
    publicName: "context_bundle_nonces",
    prismaModel: "ChatContextBundleConsumption",
    state: "excluded",
    exclusionReason:
      "A short-lived concurrency nonce with no user-meaningful content, deleted with the account.",
  },
  {
    domain: "semanticRetrievalCache",
    publicName: "semantic_retrieval_cache",
    prismaModel: "SemanticRetrievalCache",
    state: "excluded",
    exclusionReason:
      "A working record kept for ten minutes: ids of the user's own memories or knowledge chunks with a relevance score, the vector of one question, or a note that a retrieval call failed. It holds none of their text, the rows it points at are exported at their source, and it is swept on expiry and deleted with the account.",
  },
  {
    domain: "routingRun",
    publicName: "routing_observations",
    prismaModel: "RoutingRun",
    state: "excluded",
    exclusionReason:
      "Shadow routing telemetry: which model the Router would have chosen, as versions, labels and counts. It holds nothing the user wrote -- no message text, no memory content, not even a message id -- and is deleted with the account.",
  },

  // Every one of the remaining domains turned out to mix. Not one was wholly
  // the user's data, which is the finding rather than an accident of drafting:
  // a table that records something a person did almost always records what it
  // cost Tomverse, which idempotency key deduplicated it, or which digest
  // reconciles it. That is exactly why the state exists.
  {
    domain: "autoRouterDecision",
    publicName: "auto_model_choices",
    prismaModel: "AutoRouterDecision",
    state: "included_filtered",
    withheldReason:
      "The user's message, previous-answer excerpt, retained rewrite and conversation topic as Auto read or produced them, and the model chosen to answer it. The candidate list, session bookkeeping, the rule's choice, the router model, token counts and timings are Tomverse's routing internals.",
  },
  {
    domain: "comparisonReview",
    publicName: "comparison_reviews",
    prismaModel: "ComparisonReview",
    state: "included_filtered",
    withheldReason:
      "The review the user asked for and read, and what it cost them. The prompt version, the internal message identifiers and the dedupe hash are Tomverse's bookkeeping for producing it.",
  },
  {
    domain: "productAnalyticsEvent",
    publicName: "product_analytics",
    prismaModel: "ProductAnalyticsEvent",
    state: "included_filtered",
    withheldReason:
      "What the user did in the product, when, and which campaign brought them: behavioural data about them, so theirs to receive. The anonymous and session identifier hashes are withheld because they are pseudonymous identifiers for a device rather than anything the user did, and the free-form properties bag is withheld because its contents are not enumerated anywhere -- exporting an unreviewed field bag is the 'everything except' pattern a field allowlist exists to prevent. Giving it a declared shape is what would let it be exported.",
  },
  {
    domain: "billingPromotionRedemption",
    publicName: "promotions",
    prismaModel: "BillingPromotionRedemption",
    state: "included_filtered",
    withheldReason:
      "Which promotion was redeemed, for what plan, and the access period it bought. The client IP and payment-method fingerprint hashes and the risk flags are abuse signals: handing a user their own fraud assessment teaches whoever is abusing the promotion how the control works.",
  },
  {
    domain: "mobileStoreTransaction",
    publicName: "store_credit_purchases",
    prismaModel: "MobileStoreTransaction",
    state: "included_filtered",
    withheldReason:
      "The store, product, credits, purchase time and refund state belong to the user. Store transaction identifiers and Tomverse's funded cost basis are withheld.",
  },
  {
    domain: "mobileStorePurchaseAuthorization",
    publicName: "pending_store_credit_purchases",
    prismaModel: "MobileStorePurchaseAuthorization",
    state: "included_filtered",
    withheldReason: "The store, product and authorization time belong to the user; internal authorization identifiers are withheld.",
  },
  {
    domain: "creditLot",
    publicName: "credit_lots",
    prismaModel: "CreditLot",
    state: "included_filtered",
    withheldReason:
      "How many credits the user has, where they came from, and when they expire. The funded-cost columns are what those credits cost Tomverse, not what the user paid.",
  },
  {
    domain: "creditLedgerEntry",
    publicName: "credit_ledger",
    prismaModel: "CreditLedgerEntry",
    state: "included_filtered",
    withheldReason:
      "Every movement of the user's credit balance and what it stood at afterwards. The funded-cost deltas are Tomverse's cost basis, and the metadata bag is an unenumerated field bag.",
  },
  {
    domain: "creditDebtEntry",
    publicName: "credit_debts",
    prismaModel: "CreditDebtEntry",
    state: "included_filtered",
    withheldReason: "Same cost basis and metadata bag as credit_ledger.",
  },
  {
    domain: "messageArtifact",
    publicName: "generated_files",
    prismaModel: "MessageArtifact",
    state: "included_filtered",
    withheldReason:
      "The files an assistant answer produced for the user: name, format, size, which answer and model made each one, explicit revision edges and any retained validated workbook specification. The file bytes themselves are not in this export -- they are binaries in object storage, which is a gap rather than a withholding, and remain downloadable from the conversation while it exists. The private object storage key is withheld.",
  },
  {
    domain: "artifactShare",
    publicName: "shared_pages",
    prismaModel: "ArtifactShare",
    state: "included_filtered",
    withheldReason:
      "Each public share link made from a previewed page: the page as it was shared, which conversation, answer and file it came from, its kind and when it was made and expires. The link token is withheld: it is the whole secret of a public page, and an export file holding it would hold a working key to it. The derived source key is withheld as an internal identity.",
  },
  {
    domain: "codeTaskShare",
    publicName: "shared_code_tasks",
    prismaModel: "CodeTaskShare",
    state: "included_filtered",
    withheldReason: "Read-only Code snapshots shared by the account and their dates. The public link token and internal task key are withheld.",
  },
  {
    domain: "messageAttachment",
    publicName: "message_attachments",
    prismaModel: "MessageAttachment",
    state: "included_filtered",
    withheldReason:
      "The files the user attached to their messages: name, type, size, message, explicit generated-file source metadata and any independent retained workbook snapshot. Inputs may be copied from generated files without a prior download. File bytes remain in private object storage and are not included; the private storage key is withheld.",
  },
  {
    domain: "messageAttachmentUpload",
    publicName: "pending_attachment_uploads",
    prismaModel: "MessageAttachmentUpload",
    state: "included_filtered",
    withheldReason:
      "Finalized composer uploads, including generated-file copies: name, type, size, binding time, explicit source metadata and retained workbook snapshots. These rows remain after binding to support retries. File bytes are not included and the private storage key is withheld.",
  },
  {
    domain: "imageGeneration",
    publicName: "image_generations",
    prismaModel: "ImageGeneration",
    state: "included_filtered",
    withheldReason:
      "The prompt the user wrote, the settings they chose, what came back and any error they were shown, with the shape of each image produced. The image files themselves are not in this file -- they are binaries in object storage, and a JSON export cannot carry them; that is a gap rather than a withholding. Also withheld: the internal error detail, the provider request identifier, the worker lease and the idempotency keys.",
  },
  {
    domain: "imageGenerationGroup",
    publicName: "image_generation_groups",
    prismaModel: "ImageGenerationGroup",
    state: "included_filtered",
    withheldReason:
      "The grouping that makes the groupId in image_generations resolvable, and nothing else. The group idempotency key is a client-supplied deduplication token.",
  },
  {
    domain: "imageRoutingDecision",
    publicName: "image_routing_decisions",
    prismaModel: "ImageRoutingDecision",
    state: "included_filtered",
    withheldReason:
      "How Chat chose to answer a message with an image: where the choice was made, the outcome, the image model and preset, and the image group it started. Withheld: the router model id, candidate count and latency, which describe the service rather than the person. No message or prompt text is stored.",
  },
  {
    domain: "imageGenerationSignal",
    publicName: "image_feedback",
    prismaModel: "ImageGenerationSignal",
    state: "included",
  },
  {
    domain: "refundRequest",
    publicName: "refund_requests",
    prismaModel: "RefundRequest",
    state: "included_filtered",
    withheldReason:
      "What the user asked to be refunded, why, and what was decided. The internal admin note, the reviewing operator and the Stripe object identifiers are Tomverse's side of the same request.",
  },
  {
    domain: "planChangeRequest",
    publicName: "plan_changes",
    prismaModel: "PlanChangeRequest",
    state: "included_filtered",
    withheldReason:
      "Which plan the user moved between, when it applies and what it was quoted at. The Stripe subscription, item, price and schedule identifiers and the internal request fingerprint are withheld.",
  },
  {
    domain: "memoryEvidence",
    publicName: "memory_evidence",
    prismaModel: "MemoryEvidence",
    state: "included_filtered",
    withheldReason:
      "Why each memory exists: what it was drawn from, and the text where the user wrote it themselves. The evidence digest is a deduplication value.",
  },
  {
    domain: "memoryExtractionRun",
    publicName: "memory_extraction_runs",
    prismaModel: "MemoryExtractionRun",
    state: "included_filtered",
    withheldReason:
      "Each extraction the user ran, which conversations they chose for it, and how far it got. The worker lease, the prompt version and the pricing version are how Tomverse executed it.",
  },

  // --- native mobile sign-in -----------------------------------------------
  //
  // Three of the five mobile auth tables appear here; MobileRefreshRotation
  // does not, because it carries no user column at all -- it hangs off a family
  // and holds a digest, a pepper generation and four timestamps.
  {
    domain: "mobileDevice",
    publicName: "mobile_devices",
    prismaModel: "MobileDevice",
    state: "included_filtered",
    withheldReason:
      "The devices the person signed in on: the name they gave each one, whether it is an iPhone or an Android, the app version, when it was registered, when it was last used and whether it has been removed. Withheld: the server-issued device id, which is the value a live refresh token is bound to. Nothing else about the device is collected -- no model name, OS build, advertising identifier, IDFV or ANDROID_ID -- so what is missing from this export is mostly missing from the database.",
  },
  // Desktop remote control (docs/ops/desktop-remote-control.md). Both rows hold the person's own words for a few
  // minutes: task titles and progress lines, the command line or paths of a request, the text of a follow-up. Owner
  // decision 2026-11-26: neither is part of the account export. The lasting record is on the person's own PC.
  {
    domain: "desktopRemoteDevice",
    publicName: "desktop_remote_devices",
    prismaModel: "DesktopRemoteDevice",
    state: "excluded",
    exclusionReason:
      "Owner decision 2026-11-26: not exported. The latest report one signed-in PC sent about its own Code tasks (task titles, states, a few progress lines and the summary of the request on its screen), kept for a few minutes as a mirror of what is on the person's own PC, where the lasting record is.",
  },
  {
    domain: "desktopRemoteCommand",
    publicName: "desktop_remote_commands",
    prismaModel: "DesktopRemoteCommand",
    state: "excluded",
    exclusionReason:
      "Owner decision 2026-11-26: not exported. One answer, stop or follow-up the person sent from the web to their own PC, kept for a few minutes until the PC has picked it up; the task it acted on, with the follow-up in it, is on the person's own PC.",
  },
  {
    domain: "desktopRemotePasskey",
    publicName: "desktop_remote_passkeys",
    prismaModel: "DesktopRemotePasskey",
    state: "excluded",
    exclusionReason:
      "Not exported: a passkey the person registered to confirm remote approvals is a public key and a credential id, security material that identifies nothing the person can use elsewhere. The person sees its name and dates on the same screen where they remove it.",
  },
  {
    domain: "desktopRemotePasskeyChallenge",
    publicName: "desktop_remote_passkey_challenges",
    prismaModel: "DesktopRemotePasskeyChallenge",
    state: "excluded",
    exclusionReason:
      "Not exported: a random single-use challenge that lives two minutes, with the digest of the one command it is bound to.",
  },
  {
    domain: "mobileTokenFamily",
    publicName: "mobile_sessions",
    prismaModel: "MobileTokenFamily",
    state: "included_filtered",
    withheldReason:
      "One row per mobile sign-in: when it started, when it last refreshed, when it expires regardless, and whether and why it was ended. Withheld: the family id and the invalidation generation counter, both internal handles that a session-revocation check reads and that identify nothing to the person holding them.",
  },
  {
    domain: "mobileAuthEvent",
    publicName: "mobile_sign_in_events",
    prismaModel: "MobileAuthEvent",
    state: "included_filtered",
    withheldReason:
      "What happened on their mobile sign-ins -- an exchange, a refresh, a refusal, a device removed -- and when. Withheld: the device and family identifiers the row carries, which are the same internal handles withheld above. No token, fragment, digest or header value is in the table to withhold.",
  },
  {
    domain: "mobileLoginGrant",
    publicName: "mobile_login_grants",
    prismaModel: "MobileLoginGrant",
    state: "excluded",
    exclusionReason:
      "A sixty-second handshake row that lets a signed-in browser hand the native app one exchange. It holds two digests -- of the grant secret and of the PKCE verifier -- an expiry and a consumed-at, and no content the user wrote. A completed sign-in consumes it and the sweep deletes it, so an export run at any ordinary moment would find nothing to include.",
  },
  // --- external inference API (docs/policy/external-api.md) ---------------
  {
    domain: "externalApiKey",
    publicName: "api_keys",
    prismaModel: "ExternalApiKey",
    state: "included_filtered",
    withheldReason:
      "Each API key the person issued: its name, public prefix, optional credit limit, and when it was created, last used, expires and was revoked. Withheld: the SHA-256 digest of the secret, which is the value the server checks a key against. The secret itself is never stored, so it cannot be exported.",
  },
  {
    domain: "externalApiRequest",
    publicName: "api_requests",
    prismaModel: "ExternalApiRequest",
    state: "included_filtered",
    withheldReason:
      "One row per API request: which key (none for a request Desktop Code made with the signed-in Desktop session) and model, which API it came through (general or coding; empty on requests made before that was recorded), whether it streamed, the client's user agent, how it finished and when. Withheld: the digests of the request body and of the Idempotency-Key header, which are duplicate-detection values, and the internal reservation link. No prompt, output, tool argument or image is stored to export; credits are in the credit usage domains.",
  },
  {
    domain: "amuxBoardImportApproval",
    publicName: "amux_board_import_approvals",
    prismaModel: "AmuxBoardImportApproval",
    state: "excluded",
    exclusionReason:
      "Operator approval evidence for a catalog import, not customer data. The actor id is the administrator who prepared the row and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
  {
    domain: "engineeringAgentApproval",
    publicName: "engineering_agent_approvals",
    prismaModel: "EngineeringAgentApproval",
    state: "excluded",
    exclusionReason:
      "Operator decision evidence for an engineering agent draft, not customer data. The actor id is the administrator who decided and is intentionally not a User foreign key, so account deletion cannot rewrite it. A customer export receives nothing from this table.",
  },
];

/** Domains whose data reaches the export at all. */
export const EXPORTED_STATES: ExportDomainState[] = ["included", "included_filtered"];

export const isExportedState = (state: ExportDomainState) => EXPORTED_STATES.includes(state);

export const exportDomainState = (domain: string) =>
  EXPORT_DOMAIN_DECLARATIONS.find((declaration) => declaration.domain === domain);

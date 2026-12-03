# WUJUD Studio in the existing website

No new frontend framework, domain, hosting, Clerk instance or standalone API. Studio is a lazy-loaded experience in the existing React/Cloudflare site; it uses the already-mounted WUJUD Clerk provider, existing session-token hook, and existing API base URL. VITE_WUJUD_STUDIO_ENABLED=1 shows Studio at both / and /studio. This is a presentation-only rollout flag, default off. Backend allowlist and authorization remain authoritative. The API is the existing Alpha Hono service with /api/v1/studio/* mounted by the revised Alpha PR #1; ClipOps remains the rendering engine (PR #67).

When the rollout flag is off, the existing Wellness homepage remains the default. When enabled, the viral-clips landing becomes home and the original Wellness homepage stays available at /wellness. Existing account, privacy and other Wellness routes remain available. The static build reads the same flag and emits matching Studio metadata and fallback copy for / and /studio. The existing Cloudflare deployment and www redirect are reused.

## Viral clips redesign

The page leads with turning a link or video into clips with viral potential. The split hero, clip preview, how-it-works, rating explanation and FAQ describe the intended outcome, while the source controls explain the private pilot's actual availability. Native automatic processing currently requires an operator-registered authorized YouTube source and returns at most one private clip. Direct file upload is not implemented in this route. The separate existing Lovable design preview has an on-device manual video editor; it is not represented as automatic analysis in this native pilot.

The current service returns an internal editorial score without versioned scale metadata. Creative pipeline composite scores can exceed 100. Show the raw finite score, with the label "Engine editorial score", without a /100 denominator, percentage or invented component scores. Zero is valid. Missing or invalid scores display unavailable. The example preview shows a placeholder until an actual clip is analyzed. Review/QA status remains separate from the rating.

Sign-in uses the existing account; user-scoped workspace is unmounted on signout/account switch. Changing the source clears the previous result, media and rights confirmation. Private MP4 previews use revocable blob URLs on / and /studio. No access tokens are persisted and no payment or publishing action is activated.

## Validation and rollout

The production flag remains off in tracked configuration. The redesign still needs real authenticated source-to-MP4 acceptance against the existing Alpha and ClipOps services before activation. Local build and existing test results are recorded in the pull request. Native Cloudflare browser preview is unavailable in this execution environment because the runtime cannot enumerate network interfaces; this is not an application build failure. The existing Lovable preview is used for visual design review, not as a replacement domain or backend.

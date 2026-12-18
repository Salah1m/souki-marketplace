# Manual Payments — Implementation Status

## Scope and safety boundary

- Working branch: `feature/manual-payments-beta`.
- Production branch and production Supabase schema remain unchanged.
- No payment tables, receipt bucket, policies, or Edge Functions have been created.
- The existing `payments-demo/index.html` remains a browser-only localStorage simulation. Its role switch is not authorization and must not be reused as a real role selector.

## Confirmed current application integration

- `account.html` creates the existing Supabase client using the project's publishable key and obtains the signed-in session with `auth.getSession()`.
- It reads `public.admins` for the current user's `user_id`; when a row exists, it reveals the general `admin.html` entry.
- `admin.html` independently checks the current session and `public.admins`. This is the existing owner/general-admin route and must remain separate from payment reviewer access.
- `public.profiles` contains `is_verified`; `public.listings` contains `is_featured` and `featured_at`.
- Existing project tables have RLS enabled, including `admins`, `profiles`, and `listings`.
- Existing migration history currently ends with `20261212020817_add_optional_unique_profile_usernames`.
- Existing Edge Functions do not include a manual-payment order or review endpoint.
- Existing Storage buckets include `chat-media` (private) and `listing-images` (public); neither is appropriate for payment receipts.

## Required real-account behavior

1. Customer entry must appear only after a valid signed-in session. Customer reads must be limited to their own orders.
2. Owner access remains based on the existing `public.admins` assignment and is verified again on the server.
3. Payment reviewers must use a separate server-controlled assignment table. They must not be inserted into `public.admins`.
4. Reviewer pages must expose only order review operations. Catalog, pricing, transfer methods, reviewer assignments, general admin functions, and unrelated customer data remain owner-only.
5. The browser must never set approval status, reviewer identity, order price snapshots, or entitlements directly.
6. Receipts must use a dedicated private Storage bucket. Public URLs are prohibited.
7. Order creation and review/fulfillment must be authenticated server-side, atomic where required, audited, and idempotent.
8. Seller verification must not reuse `admin_set_seller_verified` for reviewers; that existing privileged function is owner-admin scoped.
9. Listing promotion requires server-controlled expiry. Subscription remains unpublished until its duration and benefits are explicitly defined.

## Current implementation blocker

The connected runtime does not have the Supabase CLI installed. The Supabase project is production-only in this workspace; no isolated database branch is available, and the owner has explicitly ruled out paid test infrastructure. The Supabase project therefore must not be modified to experiment with schema or policy changes.

The Supabase implementation skill requires creating migration files with `supabase migration new <name>`. Until a local CLI/workspace is available, a compliant migration file cannot be generated here. Do not invent a migration filename or bypass this requirement with a hand-created SQL migration.

## Next safe implementation steps

1. Prepare and review the schema, grants, RLS policies, private receipt-bucket policies, and server function contracts as a design artifact without applying them.
2. Obtain a local repository workspace with the Supabase CLI available, then generate the migration using the CLI and add it to this feature branch.
3. Implement authenticated Edge Functions and role-specific pages on this branch.
4. Test customer ownership, reviewer boundaries, owner-only configuration, private receipt access, duplicate decisions, invalid price tampering, and fulfillment idempotency against a disposable isolated backend.
5. Only after preview testing and explicit owner approval, plan any production migration/deployment.

## Supabase security review snapshot

Read-only advisor results observed on 2026-12-18 include existing warnings about callable SECURITY DEFINER functions and disabled leaked-password protection, plus existing performance findings. These are pre-existing project findings, not introduced by the manual-payments work. The payment implementation must not add broad SECURITY DEFINER functions or widen existing grants to work around RLS.

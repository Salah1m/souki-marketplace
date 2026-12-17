# Souki Manual Service Payments — Implementation Plan

## Scope
Build manual bank/agent-transfer payments for purchasing Souki services directly. This is not a wallet, points, or general account-balance system. No online payment gateway is involved.

All work is isolated to `feature/manual-payments-beta`. Do not merge to `main`, deploy Edge Functions, apply SQL to production, or change production Storage until the owner explicitly approves after preview testing.

## User flow
1. A signed-in user opens the services page and selects a published service/package.
2. The app creates a payment order using a server-validated active catalog item. The order stores immutable snapshots of service name, price, currency, and any target listing.
3. The user chooses an active transfer method and sees the beneficiary details and payment reference/instructions.
4. The user submits the transfer reference and uploads proof to a private receipt bucket. The receipt object is associated with the order and is never publicly readable.
5. The order becomes `pending_review`; the user can see its status.
6. An authorized payment reviewer or owner can inspect the order and receipt, then approve or reject with an optional internal note / user-facing reason.
7. Approval triggers one idempotent fulfillment operation. Rejection never activates the service. Every review action is audited.

## Roles and boundaries
- **Owner:** existing row in `public.admins`; may manage service catalog, prices, transfer methods, payment reviewers, all orders, and review decisions.
- **Payment reviewer:** separate server-controlled assignment, not a row in `public.admins`. May list and inspect payment orders and approve/reject them only. Cannot edit prices, transfer methods, catalog entries, reviewer assignments, listings, profiles, or general admin settings.
- **Customer:** may create orders and read only their own orders; cannot set order status, amount, service entitlement, approval fields, or receipt ownership for another user.

Authorization must be enforced by RLS and authenticated server-side Edge Function checks. Hiding UI controls is not authorization. Never trust user-editable `user_metadata` for roles. Never expose a service-role/secret key in browser code.

## Proposed data model
- `service_catalog`: owner-managed service key, localized names/descriptions, price, currency, duration, optional target requirements, active flag, sort order.
- `transfer_methods`: owner-managed method label, beneficiary name, account/RIB/reference instructions, optional logo, active flag, sort order. Do not seed or assume any provider or bank.
- `payment_reviewers`: separate reviewer assignments managed only by the owner.
- `service_payment_orders`: customer, catalog item, immutable service/price/currency snapshots, optional target listing, transfer method snapshot, reference, private receipt path, status, reviewer, review timestamps, rejection reason, and audit timestamps.
- `service_entitlements`: idempotent fulfillment record for approved purchases, with service key, user, optional listing, validity period, source order, and status.
- `service_payment_audit`: append-only record of order submission and every review/fulfillment transition.

Exact SQL, indexes, RLS policies, grants, storage policies, and fulfillment functions must be written and tested together before any production application.

## Status lifecycle
`pending_review` → `approved` or `rejected`.

No client-side update may transition an order into either terminal state. A reviewer decision must be atomic, authorized, and idempotent. Rejected orders remain visible to their owner with the reason. A new attempt creates a new order rather than rewriting the rejected one.

## Fulfillment
- Seller verification: update the existing verified state only after approved order, while preserving the existing owner verification workflow.
- Listing promotion: set the existing featured state only after approved order, with a server-controlled expiry/fulfillment record; do not allow the client to self-feature a listing.
- Subscription: do not expose or sell until the current subscription behavior and entitlements are defined; implement only when a precise service definition exists.

The catalog must not invent prices or durations. Owner configures them before publishing.

## Upload security
Use a private Storage bucket for receipts. Object paths must be scoped to the order/customer, with upload constrained to the authenticated customer and read access limited to the customer, owner, and assigned payment reviewers. Do not make receipt URLs public or store long-lived public links.

## Validation and rollout
1. Inspect the current project schema, policies, admin authorization, Storage buckets, and existing verification/featured flows.
2. Implement schema and policies in a migration file on this feature branch only.
3. Implement authenticated Edge Functions for order creation and reviewer decisions, with idempotent fulfillment and audit logging.
4. Add customer-facing service selection/order-status UI and a separate owner/reviewer payment console.
5. Test unauthorized access, cross-user order/receipt access, invalid prices, duplicate approvals, rejected orders, reviewer privilege boundaries, and all three locales.
6. Deploy only to an isolated preview backend. The current production Supabase project must not be used for destructive or schema-changing tests.
7. Ask the owner to test the preview; merge and production deployment require explicit approval.

## Current repository findings
- The current branch is `feature/manual-payments-beta`.
- The existing `public.admins` table currently grants broad administrator capabilities and must not be reused for payment reviewers.
- Existing listing promotion fields include `listings.is_featured` and `listings.featured_at`.
- Existing seller verification uses `profiles.is_verified` and `admin_set_seller_verified`; inspection confirms that RPC is `SECURITY DEFINER` and authorizes only users in `public.admins`. Do not broaden or reuse it for reviewers. Paid fulfillment needs a separate, narrowly scoped server-side path.
- Existing Storage buckets are `chat-media` (private) and `listing-images` (public). Neither is suitable for payment receipts as-is; create a dedicated private receipt bucket with explicit owner/customer/reviewer read policies.
- Existing Edge Functions include `admin-users` and notification functions. `admin-users` is a broad admin function and must not be reused for reviewer actions.
- No manual-payment tables, reviewer assignments, or transfer-provider configuration were found.
- No schema changes, Edge Function deployments, Storage changes, or production writes have been made as part of this plan.

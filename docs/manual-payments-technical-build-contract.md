# Manual Payments — Technical Build Contract

This document translates the approved plan into implementation boundaries. It is documentation only; it does not change the live site or Supabase project.

## Repository integration facts

- The current site is a static HTML application.
- The homepage loads Supabase JS v2 and creates the existing client as `window.soukiAuthClient` using the public publishable key.
- Native Android helpers also use `window.soukiAuthClient`; payment code must reuse the existing client and must not create a second auth/session client.
- The app already has Arabic/French/English translation dictionaries in page scripts. Any customer-facing payment page must provide all three locales and follow the existing language selection mechanism rather than inventing a parallel preference.
- Existing seller verification is handled by `admin_set_seller_verified`, and existing listing promotion uses `listings.is_featured` / `featured_at`. Do not call the broad admin workflow from a customer-facing page.
- The current repository has no `package.json` or `supabase/config.toml` at the root paths checked, and the current execution environment has no Supabase CLI installed. A migration must not be fabricated by guessing its filename.

## Proposed API contract

All endpoints below require a real signed-in Supabase user. The server must validate the JWT and derive the actor from the verified token; never accept an actor/user id from the browser as authority.

### Customer operations

1. `GET /service-catalog`
   - Returns only active, published services and active transfer methods.
   - Returns display snapshots only; no internal reviewer data.
   - Does not expose private receipt paths or administrative notes.

2. `POST /create-service-payment-order`
   - Input: `service_id`, optional `listing_id`, `transfer_method_id`, transfer reference, and uploaded receipt object path.
   - Server loads the current active catalog item and transfer method.
   - Server validates service-specific target requirements, ownership of any target listing, amount/currency, allowed receipt path and file metadata.
   - Server writes immutable service/price/currency and transfer-method snapshots.
   - Client cannot submit price, status, reviewer, approval timestamp, entitlement, or another customer's id.
   - Initial status is always `pending_review`.

3. `GET /my-service-payment-orders`
   - Returns only orders whose customer id matches the verified actor.
   - Receipt access is via short-lived authorized download only, not a public URL.

### Reviewer/owner operations

4. `GET /review-service-payment-orders`
   - Owner or currently assigned payment reviewer only.
   - Reviewer receives only the data required to review payments.
   - Reviewer cannot read or mutate service catalog, transfer methods, general admin data, listings, or profiles through this capability.

5. `POST /review-service-payment-order`
   - Input: order id, decision (`approve` or `reject`), and rejection reason when rejecting.
   - Server re-checks owner/reviewer authorization on every request.
   - Uses a database transaction/locked row to permit exactly one terminal decision.
   - Repeated identical requests return the already-recorded result; conflicting second decisions fail without changing fulfillment.
   - Appends an audit event for the decision.
   - Approval calls a narrow fulfillment routine in the same transaction or through a durable idempotent outbox; it never trusts client-side service claims.

## Authorization matrix

| Capability | Customer | Payment reviewer | Owner |
|---|---:|---:|---:|
| Read active services/methods | Yes | Yes | Yes |
| Create own payment order | Yes | No | Yes |
| Read own orders | Yes | No | Yes |
| Read all orders and private receipts | No | Yes | Yes |
| Approve/reject orders | No | Yes | Yes |
| Manage services/prices | No | No | Yes |
| Manage transfer details | No | No | Yes |
| Assign/remove reviewers | No | No | Yes |
| Change listings/profiles/general admin | No | No | Existing owner workflow only |

Reviewer access must be represented in a separate server-controlled table. A row in `public.admins` is not a reviewer assignment and must never be created for a reviewer.

## Storage rules

- Dedicated private bucket: `payment-receipts`.
- Object key format: `<authenticated-user-uuid>/<order-uuid>/<random-file-name>`.
- Allow only the supported image/PDF types and a conservative size limit.
- Upload only after an order has been created and only into that order's exact path.
- Storage read policy must verify order ownership or current reviewer/owner authorization; avoid broad bucket-wide reviewer access if the policy can scope to the order.
- No public bucket, public URL, service-role key, or permanent signed URL.

## Fulfillment rules

- Seller verification: only after approved order; use a narrow server-side routine and preserve the existing owner-only verification operation.
- Listing feature: only after approved order, with server-calculated start/end times and a durable entitlement record. Client cannot write `is_featured` or `featured_at`.
- Subscription: hidden from the catalog until its current behavior, renewal/expiry, cancellation and exact entitlements are defined.
- Never seed invented prices, durations, or transfer account details.

## Required automated/manual tests before preview release

- Anonymous user cannot read/create orders.
- Customer A cannot read Customer B's order or receipt.
- Customer cannot set amount, currency, status, reviewer, or entitlement.
- Customer cannot attach a receipt to an order they do not own.
- Inactive service/method cannot be purchased.
- Price or service changes after order creation do not rewrite the order snapshot.
- Reviewer can review payments but cannot access owner-only catalog/method/reviewer management.
- Removed reviewer immediately loses reviewer access on the next server authorization check.
- Duplicate approvals do not duplicate entitlements or extend a promotion twice.
- Rejection never activates a service; retry requires a new order.
- Invalid/expired target listing cannot be fulfilled.
- Receipt is not accessible from an anonymous/public URL.
- Arabic, French and English UI and error states work on web and Android WebView.
- Existing login, account, listing, profile, chat, notification and feed flows remain unchanged.

## Release gates

1. Implement schema through a real Supabase migration created with the Supabase CLI.
2. Apply and test it only against an isolated local or separate non-production Supabase project.
3. Run RLS/storage security checks and Edge Function tests.
4. Deploy functions only to the isolated preview backend.
5. Connect a branch preview UI to that preview backend and test all three locales.
6. Owner explicitly approves before any production schema, Storage, Edge Function, or Cloudflare deployment.

## Current safety status

- This contract is documentation only.
- No production SQL, Storage bucket, Edge Function, or application code has been changed.
- No service-role or secret key is stored in the repository.
- The next implementation step is blocked on obtaining a local Supabase CLI/repository workspace or an isolated non-production Supabase project. Do not work around this by applying changes to the live project.

# VEGIFY Firestore Security Specification

## Collections & Access Boundaries
- `/customers/{uid}`: Private personal profile (PII: name, email, phone, address, area/mohalla, city, optional GPS). Readable and writable **only** by `request.auth.uid == uid` or verified Admin. Public access is strictly denied.
- `/customers/{uid}/addresses/{addressId}`: Private saved delivery addresses. Readable, creatable, updatable, and deletable **only** by `request.auth.uid == uid` or verified Admin.
- `/customers/{uid}/orders/{orderId}`: Private customer order history. Readable and creatable **only** by `request.auth.uid == uid` or verified Admin.
- `/admins/{uid}`: Admin role marker documents. Readable only by the owner checking self or a verified Admin; writable only by verified Admin.
- Default catch-all `/{document=**}`: **DENY ALL**.

## Admin Authorization
A user is considered Admin only when authenticated **and**:
1. `request.auth.token.email == 'ashuofficial2093@gmail.com' && request.auth.token.email_verified == true`, OR
2. `exists(/databases/$(database)/documents/admins/$(request.auth.uid))`.

Client-supplied custom role fields inside `/customers/{uid}` are strictly forbidden and never trusted.

## Core Data Invariants
1. **Immutable identity**: `uid` (on profiles), `ownerUid` (on addresses/orders), and `createdAt` can never be modified after creation.
2. **Path-identity binding**: `doc.uid == uid`, `doc.ownerUid == uid`, `doc.id == addressId` / `orderId`.
3. **Server timestamps**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
4. **Closed schema (allowlists)**: Only documented fields are accepted via `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
5. **Type & bounds checking**: Strings have strict max lengths, coordinates are bounded (`-90..90`, `-180..180`), money/weight fields are non-negative numbers, `items` list is bounded (`1..50`).
6. **Order lifecycle & cancellation lock**:
   - Customer creates orders strictly with `status == 'Order Received'` and `approvalStage == 'main'`.
   - Customer cannot self-approve orders or alter prices, weights, or items after creation.
   - Customer can record `whatsappOpenedAt` or cancel only before `'Out for Delivery'` / `'Delivered'` / `'Cancelled'`.
   - Terminal states (`'Delivered'`, `'Cancelled'`) are permanently locked against customer mutation.
7. **Zero public PII**: Unauthenticated visitors and other signed-in customers can never read, list, create, update, or delete another UID's documents.

## "Dirty Dozen" Adversarial Scenarios
1. Unauthenticated `get` / `list` on `/customers/{uid}` → **DENY**
2. Customer A (`uidA`) reading `/customers/{uidB}` → **DENY**
3. Customer A reading/listing `/customers/{uidB}/addresses` → **DENY**
4. Customer A reading/listing `/customers/{uidB}/orders` → **DENY**
5. Customer A creating `/customers/{uidA}` with spoofed `uid: "uidB"` → **DENY**
6. Customer A updating `/customers/{uidA}` to change `uid`, `email`, or `createdAt` → **DENY**
7. Customer A injecting unauthorized field (e.g. `role: "admin"` or `isAdmin: true`) → **DENY**
8. Unverified email user matching admin email string (`email_verified: false`) → **DENY**
9. Customer A creating an order with `status: "Approved"` or negative `total` → **DENY**
10. Customer A approving or modifying prices/items on an existing order → **DENY**
11. Customer A cancelling an order already `'Out for Delivery'` or `'Delivered'` → **DENY**
12. Oversized string payloads (>400 chars address, >50 items) or invalid GPS (`lat: 999`) → **DENY**

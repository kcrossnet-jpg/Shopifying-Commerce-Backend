# Firestore Security Specification — KCross India Beauty Store

## 1. Data Invariants (Master Source of Truth)
1. **Default-Deny Safety Net**: Every path not explicitly matched is denied for both reads and writes.
2. **Verified Identity & Anti-Spoofing**: All write operations and PII reads require `request.auth != null && request.auth.token.email_verified == true`. Role escalation via client claims is impossible because admin authority derives exclusively from `/admins/{uid}` (`exists()`) or the bootstrapped verified admin email `kcross.net@gmail.com` / `Kcross.net@gmail.com` with `email_verified == true`.
3. **Path Variable Hardening (`isValidId`)**: All single-document operations (`get`, `create`, `update`, `delete`) validate document IDs against `^[a-zA-Z0-9_\-]+$` and length `1..128`.
4. **Owner & Admin PII Isolation**:
   - User PII (`email`, `phoneNumber`, `defaultAddress`, `defaultCity`, `defaultPinCode`) is isolated to `/users/{userId}/private/{profileId}` and readable/writable only by the owning UID or verified admin.
   - `/orders/{orderId}` and `/customers/{customerId}` contain PII (`customerEmail`, `phone`, `address`) and are readable/listable ONLY when `isAdmin() || resource.data.ownerId == request.auth.uid`. Blanket `isSignedIn()` reads/lists are strictly forbidden.
5. **Relational & Atomicity Integrity**:
   - `/orders/{orderId}/items/{itemId}` enforces the Master Gate (`get(/databases/$(database)/documents/orders/$(orderId))`) so subcollection access stays synchronously bound to the parent order's owner/admin, plus `existsAfter` on create for batch atomicity.
   - `/inventoryMovements/{movementId}` is an immutable audit ledger (`update, delete: if false`) requiring `exists(/databases/$(database)/documents/products/$(incoming().productId)) || existsAfter(/databases/$(database)/documents/products/$(incoming().productId))`.
6. **Terminal State Locking & Immortal Fields**:
   - Once an order reaches `delivered` or `cancelled`, non-admin updates are blocked (`existing().status != 'delivered' && existing().status != 'cancelled'`).
   - `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated Order Read/Write**: Unauthenticated `get(/orders/ord_1)` or `create(/orders/ord_1)` -> `PERMISSION_DENIED`.
2. **Email Spoofing (`email_verified: false`)**: User with `token.email = "kcross.net@gmail.com"` and `email_verified: false` attempting `list(/orders)` -> `PERMISSION_DENIED`.
3. **Self-Assigned Admin Privilege Escalation**: Non-admin user creating `/users/{uid}` with `role: "admin"` or creating `/admins/{uid}` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection ("Ghost Field")**: Authenticated owner creating `/products/prod_1` with valid fields plus ghost key `isVerified: true` -> `PERMISSION_DENIED` (`keys().hasOnly(...)`).
5. **Cross-Tenant Order PII Read**: User B attempting `get(/orders/ord_userA)` or `list(/orders)` without matching `ownerId` -> `PERMISSION_DENIED`.
6. **Blanket Customer List Scraping**: Non-admin User B attempting unfiltered `list(/customers)` -> `PERMISSION_DENIED`.
7. **ID Poisoning Attack**: Writing `/products/../../../../etc/passwd` or 500-char random junk ID -> `PERMISSION_DENIED` (`isValidId`).
8. **Value Poisoning on Update**: Owner updating `/orders/ord_1` with `affectedKeys().hasOnly(['status', 'updatedAt'])` while injecting `status: 12345` or 5KB string -> `PERMISSION_DENIED` (`isValidOrder(incoming())`).
9. **Terminal State Bypass**: Non-admin owner attempting to modify `/orders/ord_1` from `delivered` back to `pending_payment` -> `PERMISSION_DENIED`.
10. **Immortal Field Tampering**: Owner updating `/products/prod_1` attempting to mutate `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
11. **Temporal Integrity Forgery**: Creating `/orders/ord_1` with backdated client timestamp `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
12. **Orphaned Inventory Movement**: Creating `/inventoryMovements/mov_1` referencing nonexistent `productId: "missing_prod"` -> `PERMISSION_DENIED` (`exists()` / `existsAfter()`).

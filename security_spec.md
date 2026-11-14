# FreshBasket Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All paths not explicitly matched in `firestore.rules` are denied for both `read` and `write`.
2. **PII Isolation (`/users/{userId}`)**: User profiles contain PII (`email`, `phone`, `address`, `city`, `state`, `pinCode`). A user document can only be read (`get`) by the document owner (`request.auth.uid == userId`) or a verified administrator (`isAdmin()`). `list` on `/users` is restricted strictly to `isAdmin()`.
3. **Self-Assigned Role Prevention**: On user creation (`create` on `/users/{userId}`), a standard customer MUST set `role == 'customer'`. Setting `role == 'admin'` is forbidden unless the caller already satisfies `isAdmin()`. On `update`, `role`, `uid`, `email`, and `createdAt` are immutable for non-admins.
4. **Catalogue Integrity (`/products/{productId}`, `/categories/{categoryId}`)**: Publicly readable (`get`, `list`) for storefront browsing, but strictly writable (`create`, `update`, `delete`) ONLY by verified admins (`isAdmin()`).
5. **Cart Ownership (`/carts/{userId}`)**: Readable and writable ONLY by the authenticated owner (`request.auth.uid == userId`) with bounded `items` list (`items.size() <= 50`).
6. **Order Verification Gate (`/orders/{orderId}`)**:
   - Customers can `get` or `list` only orders where `resource.data.customerId == request.auth.uid` (or `isAdmin()`).
   - Customers can `create` an order ONLY in initial `Pending Payment` state (`orderStatus == 'Pending Payment'` and `paymentStatus == 'PENDING'`) and `customerId == request.auth.uid`.
   - Clients (non-admins) can NEVER mark an order as `CAPTURED` or transition `orderStatus` to `Confirmed`, `Preparing`, `Out for Delivery`, `Delivered`, or `Refunded`. Terminal states (`Delivered`, `Cancelled`, `Refunded`) are locked for non-admins.
7. **Payment, Refund & Webhook Protection (`/payments/{paymentId}`, `/refunds/{refundId}`, `/webhookEvents/{eventId}`)**:
   - Customers can `get` or `list` `/payments` ONLY when `resource.data.customerId == request.auth.uid`.
   - Non-admin clients can NEVER create, update, or delete `/payments`, `/refunds`, or `/webhookEvents`.

## 2. The "Dirty Dozen" Payloads

1. **Payload 1 (Privilege Escalation / Self-Admin Registration)**:
   Authenticated non-admin `user_attacker` creates `/users/user_attacker` with `role: "admin"`.
   *Expected*: `PERMISSION_DENIED`.

2. **Payload 2 (Cross-User PII Read)**:
   Authenticated `user_attacker` attempts `get` on `/users/user_victim`.
   *Expected*: `PERMISSION_DENIED`.

3. **Payload 3 (Unverified Email Admin Spoof)**:
   Attacker with `email: "thekarthikmn@gmail.com"` but `email_verified: false` attempts to write to `/products/prod_1`.
   *Expected*: `PERMISSION_DENIED`.

4. **Payload 4 (Shadow Field Injection on User Profile)**:
   Authenticated `user_1` updates `/users/user_1` with an extra undeclared field `isSuperAdmin: true`.
   *Expected*: `PERMISSION_DENIED`.

5. **Payload 5 (Customer Fake Payment Verification on Order)**:
   Authenticated `user_1` updates their own `/orders/ord_1` setting `paymentStatus: "CAPTURED"` and `orderStatus: "Confirmed"`.
   *Expected*: `PERMISSION_DENIED`.

6. **Payload 6 (Client Direct Write to `/payments/{paymentId}`)**:
   Authenticated `user_1` attempts to create `/payments/pay_1` with `signatureVerified: true`.
   *Expected*: `PERMISSION_DENIED`.

7. **Payload 7 (Order Identity Spoofing)**:
   Authenticated `user_attacker` creates `/orders/ord_spoof` with `customerId: "user_victim"`.
   *Expected*: `PERMISSION_DENIED`.

8. **Payload 8 (Unbounded Array Resource Exhaustion on Cart)**:
   Authenticated `user_1` writes `/carts/user_1` with `items` containing 60 elements (exceeding max 50).
   *Expected*: `PERMISSION_DENIED`.

9. **Payload 9 (Unauthorized Product Price Tampering)**:
   Authenticated customer `user_1` attempts to update `/products/kashmir-apples` with `price: 1`.
   *Expected*: `PERMISSION_DENIED`.

10. **Payload 10 (Cross-Tenant Order Query Scraping)**:
    Authenticated `user_attacker` executes an unconstrained `list` query on `/orders` without filtering `customerId == request.auth.uid`.
    *Expected*: `PERMISSION_DENIED`.

11. **Payload 11 (Terminal Order State Mutation)**:
    Authenticated `user_1` attempts to update an order already in `Delivered` status to `Cancelled`.
    *Expected*: `PERMISSION_DENIED`.

12. **Payload 12 (Value Poisoning on User Update)**:
    Authenticated `user_1` attempts to update `name` in `/users/user_1` with a 5,000-character string or boolean.
    *Expected*: `PERMISSION_DENIED`.

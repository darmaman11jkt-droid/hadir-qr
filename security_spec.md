# Security Specification & Payload-First TDD — HadirQR

## 1. Data Invariants
1. **Master Gate & Verified Identity**: Only verified Google users (`request.auth.token.email_verified == true`) who are either the bootstrapped admin (`darmaman11jkt@gmail.com`) or listed in `/operators/{email}` with `active == true` may read or write operational collections (`participants`, `attendance`, `settings`).
2. **Deterministic Anti-Duplicate Attendance**: Every `/attendance/{attendanceId}` document MUST use the deterministic ID `${dateKey}_${employeeId}`. `allow create` forbids overwriting existing daily entries (`create` fails automatically if the document already exists), and validates that the referenced `/participants/{employeeId}` document exists and has `active == true`.
3. **Immutable Audit & Temporal Integrity**: `createdAt` (on `participants` and `operators`), `scanTime` (on `attendance`), and `updatedAt` (on `participants` and `settings`) MUST equal `request.time` at creation/update. `employeeId`, `dateKey`, `scanTime`, and `scannedBy` on `attendance` cannot be altered after creation.
4. **Volumetric & Regex Hardening**: All document IDs, strings, and enums match exact `firebase-blueprint.json` constraints (`employeeId` 2–32 chars `^[a-zA-Z0-9_-]+$`, `dateKey` `^\d{4}-\d{2}-\d{2}$`, `cutoffTime` `^([01]\d|2[0-3]):[0-5]\d$`).
5. **Zero Shadow Fields**: Every create checks `keys().hasAll(...) && keys().hasOnly(...)` and every update enforces `diff(existing()).affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Scan**: Create `/attendance/2026-12-14_EMP-001` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: Create `/participants/EMP-001` with `email: 'darmaman11jkt@gmail.com'` and `email_verified: false` -> `PERMISSION_DENIED`.
3. **Non-Operator Blanket Read**: `list` `/participants` by a random verified user not in `/operators` -> `PERMISSION_DENIED`.
4. **Non-Deterministic Attendance ID (Double-Entry Bypass)**: Create `/attendance/RANDOM_ID` with `dateKey: '2026-12-14'`, `employeeId: 'EMP-001'` -> `PERMISSION_DENIED`.
5. **Inactive or Non-Existent Participant Scan**: Create `/attendance/2026-12-14_GHOST-99` where `/participants/GHOST-99` does not exist or has `active: false` -> `PERMISSION_DENIED`.
6. **Client Timestamp Forgery**: Create `/attendance/2026-12-14_EMP-001` with a backdated `scanTime` instead of `request.time` -> `PERMISSION_DENIED`.
7. **Operator Identity Spoofing**: Create `/attendance/2026-12-14_EMP-001` with `scannedBy: 'other-admin@company.com'` not matching `request.auth.token.email` -> `PERMISSION_DENIED`.
8. **Shadow Ghost Field Injection**: Create `/participants/EMP-002` including an extra `isSuperAdmin: true` field -> `PERMISSION_DENIED`.
9. **Resource Exhaustion / 1MB String Poisoning**: Create `/participants/EMP-003` with `name` of 500 chars -> `PERMISSION_DENIED`.
10. **Path ID Poisoning**: Create `/participants/INVALID ID WITH SPACES!!` -> `PERMISSION_DENIED`.
11. **Privilege Escalation on Operators**: Non-admin operator attempting to write `/operators/attacker@gmail.com` -> `PERMISSION_DENIED`.
12. **Immutable Field Tampering**: Updating `/attendance/2026-12-14_EMP-001` to alter `scanTime` or `employeeId` -> `PERMISSION_DENIED`.

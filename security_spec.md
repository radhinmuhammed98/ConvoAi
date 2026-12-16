# Firestore Security Specification

## 1. Data Invariants
1. **Workspaces (`/workspaces/{userId}`)**:
   - A workspace document can only be read, created, or updated by the authenticated, email-verified user whose `request.auth.uid == userId`.
   - `ownerId` is immutable and must equal `userId`.
   - API keys are never stored in Firestore; only non-secret bot config (`botA*`, `botB*`), `maxTurns`, and `delaySeconds` are permitted.
   - `createdAt` is immutable and verified against `request.time`; `updatedAt` is verified against `request.time` on every write.
2. **Sessions (`/sessions/{sessionId}`)**:
   - Every session belongs strictly to `ownerId == request.auth.uid`.
   - `list` queries are strictly constrained to `resource.data.ownerId == request.auth.uid`.
   - `ownerId`, `starterPrompt`, and `createdAt` are immutable after creation.
   - All strings enforce explicit `.size()` bounds; `status` is strictly an allowed enum (`idle`, `running`, `waiting`, `paused`, `error`, `completed`).
3. **Messages Subcollection (`/sessions/{sessionId}/messages/{messageId}`)**:
   - **Master Gate**: Single-document `get`, `create`, `update`, and `delete` verify parent session ownership (`get(/databases/$(database)/documents/sessions/$(sessionId)).data.ownerId == request.auth.uid`).
   - `list` queries enforce `resource.data.ownerId == request.auth.uid`.
   - `sessionId` must match the path parameter `{sessionId}` and `ownerId` must match `request.auth.uid`.
   - Messages are append-only (`update: if false`) so historical turns and user interventions cannot be silently altered.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write**: Any `get`, `list`, `create`, `update`, `delete` with `request.auth == null`.
2. **Unverified email**: User authenticated with `email_verified: false` attempting to create a workspace or session.
3. **Cross-user workspace hijack**: User B (`uid_b`) attempting to read or write `/workspaces/uid_a`.
4. **Identity spoofing on session create**: User A (`uid_a`) creating `/sessions/s1` with `ownerId: "uid_b"`.
5. **Shadow / Ghost field injection**: Creating a session with an extra `isAdmin: true` or `apiKey: "sk-..."` field (blocked by `keys().hasOnly(...)`).
6. **ID poisoning**: Creating `/sessions/` with a 200-char ID or invalid characters like `../other` (blocked by `isValidId()`).
7. **List scraping**: Running `collection('sessions')` without `where('ownerId', '==', uid)` (blocked by `allow list: if ... resource.data.ownerId == request.auth.uid`).
8. **Orphaned subcollection write**: User B creating `/sessions/s_of_user_A/messages/m1` even with `ownerId: "uid_b"` (blocked by Master Gate `get()` on parent session).
9. **Path/body sessionId mismatch**: Creating `/sessions/s1/messages/m1` with `sessionId: "s2"` (blocked by `incoming().sessionId == sessionId`).
10. **Owner mutation on update**: User A updating `/sessions/s1` to change `ownerId` or `starterPrompt` or `createdAt` (blocked by `affectedKeys().hasOnly(...)` + immutability checks).
11. **Timestamp spoofing**: Creating or updating a session with `createdAt` or `updatedAt` set to a client-chosen past/future timestamp instead of `request.time`.
12. **Resource exhaustion**: Injecting a >60KB `content` string or >120-char `title` (blocked by `.size()` bounds).

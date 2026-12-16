# core/auth
Handles JWT verification guard and device registration logic.
All API routes extract tenantId and branchId exclusively from the verified JWT/session — never from request body. Device lastSeenAt is updated throttled from auth helpers and token refresh.

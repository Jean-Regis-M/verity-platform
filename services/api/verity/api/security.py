"""Request limits, per-client rate limiting and security headers (pure ASGI)."""

from __future__ import annotations

import json
import os
import time
from collections import defaultdict, deque

MAX_BODY = 600_000  # bytes

HEADERS = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"strict-transport-security", b"max-age=63072000; includeSubDomains"),
    (b"cache-control", b"no-store"),
    (b"cross-origin-resource-policy", b"cross-origin"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
]
_API_CSP = (b"content-security-policy", b"default-src 'none'; frame-ancestors 'none'")


class RateLimiter:
    def __init__(self, limit: int, window: float = 60.0) -> None:
        self.limit, self.window = limit, window
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, cost: int = 1, now: float | None = None) -> float:
        """Return 0 if allowed, otherwise seconds until the next free slot."""
        now = time.monotonic() if now is None else now
        hits = self._hits[key]
        while hits and hits[0] <= now - self.window:
            hits.popleft()
        if len(hits) + cost > self.limit:
            return max(1.0, self.window - (now - hits[0]) if hits else self.window)
        hits.extend([now] * cost)
        if len(self._hits) > 10_000:  # bound memory
            self._hits.clear()
        return 0.0


def client_key(scope) -> str:
    """Client address for rate limiting.

    Proxy headers are used only when configured. CLIENT_IP_HEADER names a header the
    edge proxy overwrites (for example cf-connecting-ip behind Cloudflare); otherwise
    TRUST_PROXY=1 takes the X-Forwarded-For hop added by the nearest proxy.
    """
    if name := os.getenv("CLIENT_IP_HEADER", "").lower().encode():
        for key, value in scope.get("headers", []):
            if key == name:
                return value.decode("latin-1")[:64]
    if os.getenv("TRUST_PROXY") == "1":
        for name, value in scope.get("headers", []):
            if name == b"x-forwarded-for":
                hops = [h.strip() for h in value.decode("latin-1").split(",") if h.strip()]
                depth = int(os.getenv("PROXY_HOPS", "1"))
                if len(hops) >= depth:
                    return hops[-depth]
    return (scope.get("client") or ("unknown", 0))[0]


class Guard:
    def __init__(self, app, per_minute: int | None = None) -> None:
        self.app = app
        self.limiter = RateLimiter(per_minute or int(os.getenv("RATE_LIMIT_PER_MINUTE", "60")))

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        docs = scope["path"] in {"/docs", "/redoc"}

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                extra = HEADERS if docs else [*HEADERS, _API_CSP]
                message = {**message, "headers": [*message.get("headers", []), *extra]}
            await send(message)

        if scope["method"] == "POST":
            # live discovery fans out to third parties, so it costs more
            cost = 4 if scope["path"].endswith("/similarity/check") else 1
            wait = self.limiter.allow(client_key(scope), cost)
            if wait:
                return await _reply(send_with_headers, 429, "Too many requests. Please wait and try again.",
                                    [(b"retry-after", str(int(wait)).encode())])
            body = bytearray()
            more = True
            while more:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                body += message.get("body", b"")
                more = message.get("more_body", False)
                if len(body) > MAX_BODY:
                    return await _reply(send_with_headers, 413, "Request is too large.")
            replayed = False

            async def replay():
                nonlocal replayed
                if replayed:
                    return await receive()
                replayed = True
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            return await self.app(scope, replay, send_with_headers)
        return await self.app(scope, receive, send_with_headers)


async def _reply(send, status: int, detail: str, extra: list | None = None) -> None:
    body = json.dumps({"detail": detail}).encode()
    await send({"type": "http.response.start", "status": status,
                "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()),
                            *(extra or [])]})
    await send({"type": "http.response.body", "body": body})

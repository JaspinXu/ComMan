"""Optional personal-deployment token and process-local token bucket."""

import hmac
import time
from threading import Lock


class TokenBucket:
    def __init__(self, per_minute: int):
        self.capacity = per_minute
        self.tokens = float(per_minute)
        self.updated = time.monotonic()
        self.lock = Lock()

    def allow(self) -> bool:
        with self.lock:
            now = time.monotonic()
            self.tokens = min(self.capacity, self.tokens + (now - self.updated) * self.capacity / 60)
            self.updated = now
            if self.tokens < 1:
                return False
            self.tokens -= 1
            return True


def authorized(header: str, token: str) -> bool:
    return hmac.compare_digest(header.encode(), ("Bearer " + token).encode())

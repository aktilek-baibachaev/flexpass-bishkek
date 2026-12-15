"""Токены клиентов и залов, коды доступа залов. В базе — только хэши."""
import hashlib
import hmac
import secrets


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_access_code() -> str:
    """Код доступа зала: 6 цифр, не начинается с 0."""
    return str(100000 + secrets.randbelow(900000))


def new_salt() -> str:
    return secrets.token_hex(16)


def hash_code(code: str, salt: str) -> str:
    return hashlib.sha256(f"{salt}:{code.strip()}".encode("utf-8")).hexdigest()


def check_code(code: str, salt: str, expected_hash: str) -> bool:
    return hmac.compare_digest(hash_code(code, salt), expected_hash)

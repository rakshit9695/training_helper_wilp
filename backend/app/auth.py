"""Lightweight signed-token auth tying a connection to a (room_id, role)."""
from itsdangerous import TimestampSigner, BadSignature, SignatureExpired
from .config import settings

_signer = TimestampSigner(settings.app_secret)


def issue_token(room_id: str, role: str) -> str:
    """role must be 'host' or 'viewer'."""
    if role not in ("host", "viewer"):
        raise ValueError("invalid role")
    payload = f"{room_id}:{role}"
    return _signer.sign(payload.encode("utf-8")).decode("utf-8")


def verify_token(token: str, room_id: str, role: str | None = None) -> str:
    """Returns the role if valid; raises ValueError otherwise."""
    try:
        raw = _signer.unsign(token.encode("utf-8"), max_age=settings.token_ttl_seconds)
    except SignatureExpired:
        raise ValueError("token expired")
    except BadSignature:
        raise ValueError("invalid token")
    try:
        tok_room, tok_role = raw.decode("utf-8").split(":", 1)
    except ValueError:
        raise ValueError("malformed token")
    if tok_room != room_id:
        raise ValueError("token room mismatch")
    if role is not None and tok_role != role:
        raise ValueError("token role mismatch")
    return tok_role

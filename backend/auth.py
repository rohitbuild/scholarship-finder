"""Production-grade authentication using stdlib scrypt + DB session tokens."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
PHONE_RE = re.compile(r"^[+\d][\d\s\-()]{6,19}$")
CLIENT_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,80}$")
DEFAULT_SESSION_DAYS = 1
REMEMBER_SESSION_DAYS = 30
VALID_ROLES = {"student", "parent", "counselor", "admin"}


def hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
    return digest.hex(), salt.hex()


def verify_password(password: str, expected_hash: str, salt_hex: str) -> bool:
    derived, _ = hash_password(password, salt_hex)
    return hmac.compare_digest(derived, expected_hash)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _serialize_user(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "name": row["name"],
        "email": row["email"],
        "phone": row["phone"] or "",
        "preferred_state": row["preferred_state"] or "",
        "role": row["role"] or "student",
        "created_at": row["created_at"] if "created_at" in row.keys() else "",
        "last_login_at": row["last_login_at"] if "last_login_at" in row.keys() else "",
    }


def _validate_password_policy(password: str) -> None:
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters long.")
    if not any(ch.isalpha() for ch in password) or not any(ch.isdigit() for ch in password):
        raise ValueError("Password must contain both letters and at least one number.")


def create_user(
    conn: sqlite3.Connection,
    name: str,
    email: str,
    password: str,
    phone: str = "",
    preferred_state: str = "",
    role: str = "student",
    remember: bool = True,
) -> dict[str, Any]:
    clean_name = " ".join(name.strip().split())[:80]
    clean_email = email.strip().lower()[:120]
    clean_phone = phone.strip()[:24]
    clean_state = preferred_state.strip()[:60]
    clean_role = role.strip().lower() if role.strip().lower() in VALID_ROLES else "student"

    if len(clean_name) < 2:
        raise ValueError("Please enter your full name (at least 2 characters).")
    if not EMAIL_RE.match(clean_email):
        raise ValueError("Please enter a valid email address (e.g. name@example.com).")
    if clean_phone and not PHONE_RE.match(clean_phone):
        raise ValueError("Please enter a valid mobile number (digits, optional + country code).")
    _validate_password_policy(password)

    existing = conn.execute("SELECT id FROM users WHERE email = ?", (clean_email,)).fetchone()
    if existing:
        raise ValueError("An account with this email already exists. Please sign in instead.")

    pw_hash, pw_salt = hash_password(password)
    cur = conn.execute(
        """
        INSERT INTO users (name, email, phone, preferred_state, role, password_hash, password_salt, last_login_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
        """,
        (clean_name, clean_email, clean_phone, clean_state, clean_role, pw_hash, pw_salt),
    )
    user_id = int(cur.lastrowid)
    token = issue_session(conn, user_id, remember=remember)
    conn.commit()
    row = conn.execute(
        "SELECT id, name, email, phone, preferred_state, role, created_at, last_login_at FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    return {"user": _serialize_user(row), "token": token}


def login_user(
    conn: sqlite3.Connection,
    email: str,
    password: str,
    remember: bool = True,
) -> dict[str, Any]:
    clean_email = email.strip().lower()
    if not EMAIL_RE.match(clean_email):
        raise ValueError("Please enter a valid email address.")
    if not password:
        raise ValueError("Please enter your password.")

    row = conn.execute(
        """
        SELECT id, name, email, phone, preferred_state, role, created_at, last_login_at,
               password_hash, password_salt
        FROM users WHERE email = ?
        """,
        (clean_email,),
    ).fetchone()
    if not row or not verify_password(password, row["password_hash"], row["password_salt"]):
        raise ValueError("Incorrect email address or password.")

    conn.execute("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", (int(row["id"]),))
    token = issue_session(conn, int(row["id"]), remember=remember)
    conn.commit()
    updated = conn.execute(
        "SELECT id, name, email, phone, preferred_state, role, created_at, last_login_at FROM users WHERE id = ?",
        (int(row["id"]),),
    ).fetchone()
    return {"user": _serialize_user(updated), "token": token}


def update_user_profile(
    conn: sqlite3.Connection,
    user_id: int,
    name: str,
    phone: str = "",
    preferred_state: str = "",
    role: str = "student",
) -> dict[str, Any]:
    clean_name = " ".join(name.strip().split())[:80]
    clean_phone = phone.strip()[:24]
    clean_state = preferred_state.strip()[:60]
    clean_role = role.strip().lower() if role.strip().lower() in VALID_ROLES else "student"

    if len(clean_name) < 2:
        raise ValueError("Full name must be at least 2 characters.")
    if clean_phone and not PHONE_RE.match(clean_phone):
        raise ValueError("Please enter a valid mobile number.")

    conn.execute(
        """
        UPDATE users
        SET name = ?, phone = ?, preferred_state = ?, role = ?, updated_at = datetime('now')
        WHERE id = ?
        """,
        (clean_name, clean_phone, clean_state, clean_role, user_id),
    )
    conn.commit()
    row = conn.execute(
        "SELECT id, name, email, phone, preferred_state, role, created_at, last_login_at FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    return _serialize_user(row)


def change_user_password(
    conn: sqlite3.Connection,
    user_id: int,
    current_password: str,
    new_password: str,
) -> None:
    row = conn.execute(
        "SELECT password_hash, password_salt FROM users WHERE id = ?",
        (user_id,),
    ).fetchone()
    if not row or not verify_password(current_password, row["password_hash"], row["password_salt"]):
        raise ValueError("Current password is incorrect.")
    _validate_password_policy(new_password)
    if current_password == new_password:
        raise ValueError("New password must be different from your current password.")
    pw_hash, pw_salt = hash_password(new_password)
    conn.execute(
        "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE id = ?",
        (pw_hash, pw_salt, user_id),
    )
    conn.commit()


def issue_session(conn: sqlite3.Connection, user_id: int, remember: bool = True) -> str:
    raw_token = secrets.token_urlsafe(32)
    days = REMEMBER_SESSION_DAYS if remember else DEFAULT_SESSION_DAYS
    expires_at = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
        (hash_token(raw_token), user_id, expires_at),
    )
    return raw_token


def revoke_session(conn: sqlite3.Connection, raw_token: str) -> None:
    if not raw_token:
        return
    conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(raw_token),))
    conn.commit()


def get_user_from_token(conn: sqlite3.Connection, raw_token: str) -> dict[str, Any] | None:
    if not raw_token or len(raw_token) < 20:
        return None
    row = conn.execute(
        """
        SELECT u.id, u.name, u.email, u.phone, u.preferred_state, u.role,
               u.created_at, u.last_login_at, s.expires_at
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
        """,
        (hash_token(raw_token),),
    ).fetchone()
    if not row:
        return None
    try:
        exp = datetime.fromisoformat(row["expires_at"])
        if exp < datetime.now(timezone.utc):
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_token(raw_token),))
            conn.commit()
            return None
    except ValueError:
        return None
    return _serialize_user(row)


def resolve_owner(
    conn: sqlite3.Connection, auth_header: str, client_id_header: str
) -> tuple[str, dict[str, Any] | None]:
    """Return ('user:<id>', user_dict) if authenticated, else ('client:<id>', None)."""
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        user = get_user_from_token(conn, token)
        if user:
            return f"user:{user['id']}", user

    cid = client_id_header.strip()
    if CLIENT_ID_RE.match(cid):
        return f"client:{cid}", None
    return "client:anonymous", None

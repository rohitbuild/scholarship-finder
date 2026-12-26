# Security Policy

- Passwords are hashed with salted `hashlib.scrypt` and compared using `hmac.compare_digest`.
- All SQLite queries are parameterized.
- User-submitted URLs are validated strictly to `http://` or `https://`.
- All dynamic frontend strings are HTML-escaped to prevent XSS.
- Never commit `.env` or `backend/data/*.db` files.

To report a vulnerability privately, open a security advisory on [Scholarship Finder](https://github.com/rohitbuild/scholarship-finder/security).

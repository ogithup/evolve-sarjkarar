# OWASP ASVS 4.0 Level 1 checklist (ONFR-04, LN-17)

| Area | Requirement | Here | Status |
|---|---|---|---|
| V2 Authentication | No default accounts with passwords | pseudonym + role only, no passwords in v0 (local demo) | v0 limit; GP2: real auth |
| V3 Session | Signed, expiring tokens | JWT HS256, 12 h expiry; secret from `.env` (`JWT_SECRET`) | done |
| V4 Access control | Server-side checks per role | every route uses `need(...)` with the demo PERM table; approve = karar only | done |
| V5 Validation | Typed input validation | Pydantic v2 models (ranges for k, d_min, α; 21 pairs; pseudonym pattern) | done |
| V5 Output encoding | No HTML injection | React escapes text; map popups escape `<`; report via Jinja2 autoescape | done |
| V6 Crypto | No home-made crypto | PyJWT; share links use `secrets.token_urlsafe` | done |
| V7 Errors/logging | No stack traces to users | FastAPI default 500 without trace | done |
| V8 Data protection | KVKK: minimal data, consent, deletion | two separate consent boxes; "Verilerimi sil" deletes answers and consent; `delete_after` | done |
| V8 | Photo metadata | EXIF stripped from field photos | done |
| V10 Malicious code | Dependencies pinned via lock files | `package-lock.json`; Python ranges in `pyproject.toml` | partial |
| V12 Files | Upload limits | field photos only, base64 ≤ 8 MB (Pydantic `max_length`) | done |
| V13 API | CORS restricted | `CORS_ORIGINS` (default http://localhost:5173) | done |
| V14 Config | Secrets not in repo | `.env` ignored; `.env.example` only | done |

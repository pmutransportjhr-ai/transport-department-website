# Audit closure runbook (follow-up audit 12 Dec 2026, ref DWI/IS/TRANSP/WEB/26-27/187)

## Why the auditors still see 15 of 16 findings Open
Burp tests the **live server**. Everything on the audit list except finding 3 (jQuery) is an HTTP-server or
login-service behaviour, and none of it changes until the config is **active on the host that is tested**.
The 10 Nov staging check showed: self-signed certificate, jQuery 3.7.1 still deployed, `.git`/`.htaccess`/`security/`
inside the web root, header snippets "loaded" but never verified over a trusted HTTPS response, backend never inspected.
Committing to Git does not change any of that. Nothing in an HTML file can set X-Frame-Options, HSTS, cache headers,
ETag, Server or cookie flags.

## What this change set contains
| Item | Purpose |
|---|---|
| `security/nginx-production-site.conf` | One complete server config: redirect, TLS, headers, cache, error pages, file blocking, login-proxy hardening |
| `security/nginx-all-headers.conf`, `nginx-cors-exact-origin.conf`, updated `nginx-response-headers.conf` | Header set. CSP is now **enforced**, `script-src 'self'` (no `unsafe-inline`), `X-XSS-Protection: 1; mode=block`, exact-origin CORS |
| `scripts/verify-live-headers.sh` | Black-box check of every finding against a URL; paste its output into the retest evidence |
| Pages / `js/custom.js` / `js/page-init.js` | All inline `<script>`, `onclick=`, `onkeyup=`, `javascript:` removed so the strict CSP does not break the site |
| `404.html` | Generic error page (finding 2) |
| Removed | `backup/`, root `.htaccess` (Apache file with wrong values, ignored by Nginx), Bootstrap 3.3.5 leftovers, `html5shiv`, `respond`, glyphicons, `.map` references, unused CSS |
| `tests/csp-enforced-smoke.cjs`, extended `verify-static-site.cjs`, CI step | Fail the build if inline JS or a weaker CSP comes back |

## Deploy (on the audited server, in this order)
0. There is no login: stop and remove any Express/Node app, `/login` proxy or cookie-setting service on the host (`ss -ltnp`, `pm2 ls`, `systemctl list-units | grep -i node`). Then findings 2, 5 and 7 close by themselves.
1. Build the package: `bash scripts/build-deployment-package.sh /tmp/portal.tgz`; extract into a fresh release dir, switch the web root to it. **Delete** the old tree first: no `.git`, `.htaccess`, `.swp`, `security/`, `backup/` may remain in the web root (2 GB PDFs are expected; nothing else).
2. Install snippets (as `root`):
   ```sh
   cd security
   install -d /etc/nginx/snippets
   install -m644 nginx-response-headers.conf        /etc/nginx/snippets/transport-response-headers.conf
   install -m644 nginx-cors-exact-origin.conf       /etc/nginx/snippets/transport-cors-exact-origin.conf
   install -m644 nginx-production-hsts.conf         /etc/nginx/snippets/transport-production-hsts.conf
   install -m644 nginx-protect-public-files.conf    /etc/nginx/snippets/transport-protect-public-files.conf
   install -m644 nginx-all-headers.conf             /etc/nginx/snippets/transport-all-headers.conf
   install -m644 nginx-production-site.conf         /etc/nginx/conf.d/transport-portal.conf
   ```
   Edit the `EDIT` lines (hostnames, certificate paths, upstream `proxy_pass`, login path). Remove any older `server {}` for the same names. `nginx -t && systemctl reload nginx`.
3. Certificate: a **CA-trusted** certificate for the exact name or IP the auditors use. A self-signed certificate keeps finding 1 open.
4. Optional full removal of the `Server: nginx` header: install `libnginx-mod-http-headers-more-filter`, add `load_module ...` and `more_clear_headers 'Server';` (last lines of the site file).
5. Run `scripts/verify-live-headers.sh https://<audited-host>` from a machine outside the server. Fix until it prints `ALL CHECKS PASSED`. Keep the output.
6. Only then send the auditors "ready for retest", with that output attached.

## Finding by finding
| # | Finding | Fix | Where it lives | Verified by |
|---|---|---|---|---|
| 1 | Unencrypted communication | 80 redirects to 443 (fixed host allow-list), TLS 1.2/1.3, trusted cert | site conf + **certificate** | script section 1 |
| 2 | Improper error handling | generic `404.html`/`50x.html`; `proxy_intercept_errors` hides Express "Cannot GET"/stack traces | site conf | script "error handling" |
| 3 | Known-vulnerable components | jQuery 4.0.0, Bootstrap 5.3.8, Bootstrap 3.3.5 files deleted | repo + **deployed package** | script "components" |
| 4, 10 | Clickjacking / X-Frame | `X-Frame-Options: SAMEORIGIN` + CSP `frame-ancestors 'self'` | headers snippet | script |
| 5 | Cookie attributes | `proxy_cookie_flags secure httponly samesite=lax` | site conf; **app must set Path + expiry** | script + Burp post-login |
| 6 | Browser cache | `no-store` on HTML and login; `no-cache` on assets | site conf | script |
| 7 | Referer check | POST to `/login` rejected unless Referer is this site | site conf; **app still needs CSRF token** | script |
| 8 | HSTS | `max-age=31536000` on HTTPS | hsts snippet | script |
| 9 | X-XSS-Protection | `1; mode=block` | headers snippet | script |
| 11 | CORS header | fixed `Access-Control-Allow-Origin: https://transport.jharkhand.gov.in`, no wildcard/credentials | cors snippet | script |
| 12 | nosniff | `X-Content-Type-Options: nosniff` | headers snippet | script |
| 13 | CSP | enforced, `script-src 'self'` | headers snippet + inline-JS removal | script + `tests/csp-enforced-smoke.cjs` |
| 14 | Server fingerprinting | `server_tokens off` (all vhosts), upstream `X-Powered-By` stripped; optional headers-more | site conf | script |
| 15 | ETag | `etag off` | site conf | script |
| 16 | Framework disclosure | legacy libs/source-map hints removed; Bootstrap/jQuery licence banners must stay (MIT) | repo | informational, expect auditor acceptance |

## Still needs a person, not code
- **Login service source** (Express): cookie `Path`/expiry, server-issued CSRF token, generic errors, `app.disable('x-powered-by')`. See `BACKEND-INTEGRATION-REQUIRED.md`. The proxy rules above are a safety net, not a replacement.
- **Which URL do the auditors test** (IP or domain, HTTP or HTTPS)? The older plan "staging stays HTTP, no HSTS" guarantees findings 1 and 8 stay open. Production-style HTTPS must be on the tested host.
- `style-src` still allows `'unsafe-inline'` (about 1,600 inline `style=` attributes). Acceptable for the audit list; a later cleanup.
- Set the exact `/login` path in the site conf; if the app has other state-changing paths (e.g. `/api/`), copy the `location` block.

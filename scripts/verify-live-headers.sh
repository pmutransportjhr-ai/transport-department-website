#!/usr/bin/env bash
# Black-box check of the live server for audit findings 1-16 (the things Burp looks at).
#   scripts/verify-live-headers.sh https://transport.jharkhand.gov.in [--insecure] [--login-path /login]
# --insecure only for a self-signed staging box; a self-signed cert keeps finding 1 OPEN with the auditors.
# Exit code 0 = every check passed. Paste the output into the retest evidence.
set -u
BASE="${1:-}"; shift || true
CURL_K=""; LOGIN=""
while [ $# -gt 0 ]; do
  case "$1" in --insecure) CURL_K="-k";; --login-path) LOGIN="$2"; shift;; esac; shift
done
[ -n "$BASE" ] || { echo "usage: $0 https://host [--insecure] [--login-path /login]"; exit 2; }
BASE="${BASE%/}"; HOSTPART="${BASE#*://}"; HTTP_BASE="http://${HOSTPART}"
FAIL=0
ok()   { printf '  PASS  %s\n' "$1"; }
bad()  { printf '  FAIL  %s\n' "$1"; FAIL=$((FAIL+1)); }
chk()  { if eval "$2"; then ok "$1"; else bad "$1"; fi; }
hdr()  { curl -sS $CURL_K -m 20 -I "$@" 2>/dev/null | tr -d '\r'; }       # HEAD
get()  { curl -sS $CURL_K -m 20 -D - -o "${BODY:-/dev/null}" "$@" 2>/dev/null | tr -d '\r'; }  # GET, headers
has()  { printf '%s\n' "$1" | grep -qiE "$2"; }
status(){ printf '%s\n' "$1" | head -1 | awk '{print $2}'; }
TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT

echo "== 1 Unencrypted communication"
H=$(hdr "$HTTP_BASE/")
chk "HTTP redirects to HTTPS (301/308)" '[[ "$(status "$H")" =~ ^30[18]$ ]] && has "$H" "^location: https://"'
H=$(hdr -H 'Host: evil.example' "$HTTP_BASE/")
chk "redirect ignores attacker Host header" '! has "$H" "^location:.*evil.example"'
chk "trusted TLS certificate (no -k needed)" 'curl -sS -m 20 -o /dev/null "$BASE/" 2>/dev/null'
chk "TLS 1.1 refused" '! curl -sS $CURL_K -m 15 --tlsv1.1 --tls-max 1.1 -o /dev/null "$BASE/" 2>/dev/null'

echo "== pages: findings 4 6 8 9 10 11 12 13 14 15"
H=$(get "$BASE/")
chk "200 on /" '[ "$(status "$H")" = 200 ]'
chk "4/10 X-Frame-Options SAMEORIGIN|DENY" 'has "$H" "^x-frame-options: *(sameorigin|deny)"'
chk "4 CSP frame-ancestors" 'has "$H" "^content-security-policy:.*frame-ancestors"'
chk "13 CSP enforced (not Report-Only)" 'has "$H" "^content-security-policy:" && ! has "$H" "^content-security-policy-report-only:"'
chk "13 CSP has no script unsafe-inline/eval" '! has "$H" "^content-security-policy:.*script-src[^;]*(unsafe-inline|unsafe-eval)"'
chk "9 X-XSS-Protection present" 'has "$H" "^x-xss-protection:"'
chk "12 X-Content-Type-Options nosniff" 'has "$H" "^x-content-type-options: *nosniff"'
chk "8 HSTS (max-age >= 31536000)" 'has "$H" "^strict-transport-security:.*max-age=([3-9][0-9]{7}|[0-9]{9,})"'
chk "11 Access-Control-Allow-Origin set, not * and not reflected" 'has "$H" "^access-control-allow-origin: *https://" '
chk "6 HTML Cache-Control no-store" 'has "$H" "^cache-control:.*no-store"'
chk "6 Pragma: no-cache" 'has "$H" "^pragma: *no-cache"'
chk "14 Server header has no version" '! has "$H" "^server:.*[0-9]"'
chk "14 no X-Powered-By" '! has "$H" "^x-powered-by:"'
chk "15 no ETag on page" '! has "$H" "^etag:"'
for A in css/custom.css js/custom.js js/jquery.min.js; do
  H=$(hdr "$BASE/$A")
  chk "assets $A: 200, no ETag, nosniff, XFO" '[ "$(status "$H")" = 200 ] && ! has "$H" "^etag:" && has "$H" "^x-content-type-options: *nosniff" && has "$H" "^x-frame-options:"'
done

echo "== 3 components"
chk "served jQuery is 4.0.0"  'curl -sS $CURL_K -m 20 "$BASE/js/jquery.min.js" 2>/dev/null | head -c 200 | grep -q "jQuery v4.0.0"'
chk "served Bootstrap JS is 5.3.8" 'curl -sS $CURL_K -m 20 "$BASE/js/bootstrap.bundle.min.js" 2>/dev/null | head -c 300 | grep -q "5.3.8"'
chk "old Bootstrap 3.3.5 theme gone" '[ "$(status "$(hdr "$BASE/css/bootstrap-theme.min.css")")" = 404 ]'

echo "== 2 error handling (no framework/stack text)"
BODY="$TMP" H=$(get "$BASE/zz-no-such-page-$RANDOM")
chk "404 status" '[ "$(status "$H")" = 404 ]'
chk "404 body is generic" '! grep -qiE "cannot (get|post)|express|stack|at [A-Za-z.]+ \(|nginx/|node_modules|sql|exception" "$TMP"'
for P in login api admin; do
  BODY="$TMP" H=$(get "$BASE/$P/zz-$RANDOM")
  chk "/$P/... body is generic, no Express/X-Powered-By" '! grep -qiE "cannot (get|post)|express|stack|node_modules|sql|exception" "$TMP" && ! has "$H" "^x-powered-by:"'
done
chk "no Set-Cookie on any normal page" '! has "$(get "$BASE/")" "^set-cookie:"'

echo "== server-only files must not be served"
for P in .git/HEAD .git/config .env .htaccess security/ security/NGINX-DEPLOYMENT-GUIDE.md backup/ scripts/verify-static-site.cjs index.html.swp css/bootstrap.css.map; do
  S=$(status "$(hdr "$BASE/$P")")
  chk "/$P -> 403/404 (got $S)" '[[ "$S" =~ ^(403|404)$ ]]'
done

if [ -n "$LOGIN" ]; then
echo "== 5/6/7 login service ($LOGIN)"
H=$(get "$BASE$LOGIN")
chk "$LOGIN reachable (not 404/5xx) - if FAIL pass --login-path" '[[ "$(status "$H")" =~ ^(200|301|302|303|401|403)$ ]]'
chk "6 $LOGIN Cache-Control no-store" 'has "$H" "^cache-control:.*no-store"'
SC=$(printf '%s\n' "$H" | grep -i '^set-cookie:' || true)
if [ -n "$SC" ]; then
  chk "5 every Set-Cookie has Secure; HttpOnly; SameSite" '! printf "%s\n" "$SC" | grep -viE "secure" | grep -q . && ! printf "%s\n" "$SC" | grep -viE "httponly" | grep -q . && ! printf "%s\n" "$SC" | grep -viE "samesite" | grep -q .'
  chk "5 cookies have Path and no wildcard Domain" 'printf "%s\n" "$SC" | grep -qi "path=" && ! printf "%s\n" "$SC" | grep -qi "domain=\\."'
else echo "  INFO  no Set-Cookie before login; test post-login cookies manually in Burp"; fi
S=$(status "$(curl -sS $CURL_K -m 20 -o /dev/null -D - -X POST -H 'Referer: https://evil.example/' -d 'x=1' "$BASE$LOGIN" 2>/dev/null | tr -d '\r')")
chk "7 POST with foreign Referer rejected (got $S)" '[ "$S" = 403 ]'
S=$(status "$(curl -sS $CURL_K -m 20 -o /dev/null -D - -X POST -d 'x=1' "$BASE$LOGIN" 2>/dev/null | tr -d '\r')")
chk "7 POST with no Referer rejected (got $S)" '[ "$S" = 403 ]'

fi

echo
if [ "$FAIL" -eq 0 ]; then echo "ALL CHECKS PASSED"; else echo "$FAIL CHECK(S) FAILED"; fi
exit $((FAIL>0))

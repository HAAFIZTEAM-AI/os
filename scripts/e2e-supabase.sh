#!/usr/bin/env bash
# End-to-end smoke for a running app + Supabase stack (used by CI and locally).
# Prereqs:
#   - app running with SUPABASE_URL / SUPABASE_SECRET_KEY pointing at the DB
#     (locally: supabase start -> .env.local -> npm run dev)
#   - APP_URL (default http://127.0.0.1:3000)
set -euo pipefail

APP_URL="${APP_URL:-http://127.0.0.1:3000}"
echo "== e2e smoke against ${APP_URL} =="

pass=0; fail=0
check() { # name expected_status method path [extra curl args...]
  local name="$1" want="$2" method="$3" path="$4"; shift 4
  local got
  got=$(curl -s -o /dev/null -w '%{http_code}' -X "$method" "$@" "${APP_URL}${path}")
  if [ "$got" = "$want" ]; then echo "ok   ${name} (${method} ${path} -> ${got})"; pass=$((pass+1));
  else echo "FAIL ${name} (${method} ${path} -> ${got}, wanted ${want})"; fail=$((fail+1)); fi
}

# 1. unauthenticated app redirects to login
check "root redirects"      307 GET  /
check "login page renders"  200 GET  /login

# 2. CSRF: Origin: null must be rejected on state-changing methods
check "CSRF origin null"    403 POST /api/auth/login -H 'Origin: null' -H 'Content-Type: application/json' -d '{}'
check "CSRF cross origin"   403 POST /api/auth/login -H 'Origin: https://evil.example' -H 'Content-Type: application/json' -d '{}'

# 3. security headers present
hdrs=$(curl -sI "${APP_URL}/login")
for h in Content-Security-Policy Strict-Transport-Security X-Frame-Options X-Content-Type-Options Referrer-Policy Permissions-Policy; do
  if echo "$hdrs" | grep -qi "^${h}:"; then echo "ok   header ${h}"; pass=$((pass+1)); else echo "FAIL header ${h}"; fail=$((fail+1)); fi
done

# 4. rate limit: 6 bad logins -> 429 (same IP)
for i in 1 2 3 4 5 6; do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
    -d '{"email":"ratelimit-probe@example.com","password":"wrong"}' "${APP_URL}/api/auth/login")
done
if [ "$code" = "429" ]; then echo "ok   rate limit returns 429"; pass=$((pass+1)); else echo "FAIL rate limit (got ${code})"; fail=$((fail+1)); fi

echo
echo "== e2e smoke: ${pass} passed, ${fail} failed =="
[ "$fail" = 0 ]

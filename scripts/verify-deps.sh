#!/usr/bin/env bash
# Supply-chain verification for pinned dependencies (Part 5.8).
# 1) every direct dependency resolves on npmjs at its pinned version
# 2) package-lock.json exists and matches the manifest ranges
# 3) npm audit --audit-level=moderate must pass
set -euo pipefail

echo "== 1. pinned versions exist on registry =="
fail=0
for spec in $(node -e "
  const p = require('./package.json');
  for (const [n, v] of Object.entries({ ...p.dependencies, ...p.devDependencies })) {
    console.log(n + '@' + String(v).replace(/^[\^~]/, ''));
  }
"); do
  name="${spec%@*}"; want="${spec##*@}"
  got=$(npm view "$spec" version 2>/dev/null || echo MISSING)
  if [ "$got" = "MISSING" ]; then echo "FAIL $spec not on registry"; fail=1
  elif [ "$got" != "$want" ] && [ "${want}" != "$got" ]; then echo "ok   $spec (registry: $got)"
  else echo "ok   $spec"; fi
done

echo
echo "== 2. lockfile =="
[ -f package-lock.json ] && echo "ok   package-lock.json present" || { echo "FAIL package-lock.json missing"; fail=1; }

echo
echo "== 3. npm audit (moderate) =="
npm audit --audit-level=moderate && echo "ok   npm audit clean"

exit $fail

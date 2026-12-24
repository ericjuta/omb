#!/bin/bash
# Records upstream's omptype tests into fixtures/replay.
#   scripts/offline BUN=$(command -v bun) record.sh <oh-my-pi checkout> <scratch directory>
# The tests run in the scratch directory, against wrappers that log every call on the library with
# its result. A failing test is listed on standard output: `ark.objects.defaults` is expected, since
# one of its assertions compares function identity through the wrapper.
set -eu
"${OMB_OFFLINE:-scripts/offline}" --check
here=$(cd "$(dirname "$0")" && pwd)
source=$1/packages/omptype
scratch=$2
bun=${BUN:-$HOME/.bun/bin/bun}
mkdir -p "$scratch/rec" "$scratch/out"
cp -r "$source/src" "$scratch/real"
cp -r "$source/test" "$scratch/test"
cp "$here"/*.ts "$scratch/rec/"
cd "$scratch"
python3 "$here/prep.py"
# infer checks types only; the other two test the JSON Schema engine through its own fixtures.
for f in $(find test -name '*.test.ts' | grep -vE 'infer.test|json-schema-suite|json-schema-pattern'); do
	name=$(echo "${f#test/}" | sed 's/.test.ts//; s#/#.#g')
	env -i PATH=/usr/bin:/bin HOME=/nonexistent REC_OUT="out/$name.json" "$bun" test "./$f" >"out/$name.log" 2>&1 || echo "FAIL $name"
done
cp out/*.json "$here/../../replay/"

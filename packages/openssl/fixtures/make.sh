#!/usr/bin/env bash
# Makes the test certificates again. Needs the `openssl` command, 3.4 or later. The keys of the authorities are not kept.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

key() { openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$work/$1.key" 2>/dev/null; }

# issue NAME ISSUER SUBJECT EXTENSIONS [NOT_BEFORE NOT_AFTER]
issue() {
	key "$1"
	openssl req -new -key "$work/$1.key" -subj "$3" -out "$work/$1.csr"
	printf 'subjectKeyIdentifier=hash\nauthorityKeyIdentifier=keyid\n%b' "$4" >"$work/$1.ext"
	openssl x509 -req -in "$work/$1.csr" -CA "$work/$2.pem" -CAkey "$work/$2.key" -extfile "$work/$1.ext" \
		-not_before "${5:-20260101000000Z}" -not_after "${6:-20400101000000Z}" -out "$work/$1.pem" 2>/dev/null
}

leaf='basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n'
server=$leaf'extendedKeyUsage=serverAuth\n'
here='subjectAltName=DNS:localhost,IP:127.0.0.1\n'

key ca
openssl req -x509 -key "$work/ca.key" -subj '/CN=omb test root' -not_before 20260101000000Z -not_after 20400101000000Z \
	-addext 'keyUsage=critical,keyCertSign,cRLSign' -out "$work/ca.pem"
issue good ca /CN=good "$server$here"
issue expired ca /CN=expired "$server$here" 20200101000000Z 20210101000000Z
issue early ca /CN=early "$server$here" 20390101000000Z 20400101000000Z
issue wrong ca /CN=localhost "${server}subjectAltName=DNS:wrong.test\n"
issue unnamed ca /CN=localhost "$server"
issue purpose ca /CN=purpose "${leaf}extendedKeyUsage=clientAuth\n$here"
issue client ca /CN=client "${leaf}extendedKeyUsage=clientAuth\n"
# Signed by an intermediate authority, which the file has too.
issue inter ca '/CN=omb test intermediate' 'basicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign\n'
issue chained inter /CN=chained "$server$here"
cat "$work/inter.pem" >>"$work/chained.pem"
# Signed by `good`, which is no authority.
issue forged good /CN=forged "$server$here"
cat "$work/good.pem" >>"$work/forged.pem"
# Signed by itself: `self` as a plain certificate, `own` as its own authority, as `openssl req -x509` makes it.
for name in self own; do
	key $name
	openssl req -x509 -key "$work/$name.key" -subj "/CN=$name" -not_before 20260101000000Z -not_after 20400101000000Z \
		-addext "basicConstraints=critical,CA:$([ $name = own ] && echo TRUE || echo FALSE)" -addext "${here%\\n}" -out "$work/$name.pem"
done

rm -f ./*.pem ./*.key
cp "$work"/*.pem .
for name in good expired early wrong unnamed purpose client chained forged self own; do cp "$work/$name.key" .; done
rm inter.pem
openssl pkcs8 -topk8 -in client.key -passout pass:x -out locked.key

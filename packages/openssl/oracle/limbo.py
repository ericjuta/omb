#!/usr/bin/env python3
"""Runs the server cases of C2SP's x509-limbo through `shim.c`, each as a real handshake in memory.

usage: limbo.py limbo.json        (raw.githubusercontent.com/C2SP/x509-limbo/<revision>/limbo.json)

Prints every case that comes out other than the suite expects, and the totals. Cases for a fixed point in time cannot be
handshakes and are counted as skipped, as are those about revocation lists and settings that omb does not have.
"""
import collections, ctypes, ipaddress, json, os, subprocess, sys, tempfile

here = os.path.dirname(os.path.abspath(__file__))
work = tempfile.TemporaryDirectory()
so = os.path.join(work.name, "shim.so")
subprocess.check_call([os.environ.get("CC", "cc"), "-std=gnu11", "-O1", "-shared", "-fPIC", "-o", so, os.path.join(here, "../shim.c")])
lib = ctypes.CDLL(so)
for name in ("client", "server", "new", "pending", "live"):
    getattr(lib, "omb_openssl_" + name).restype = ctypes.c_int64
P, L, H = ctypes.c_char_p, ctypes.c_size_t, ctypes.c_int64
lib.omb_openssl_client.argtypes = [P, L] * 5
lib.omb_openssl_server.argtypes = [P, L] * 4 + [ctypes.c_int32]
lib.omb_openssl_new.argtypes = [H, P, L, ctypes.c_int32, P, L]
lib.omb_openssl_feed.argtypes = [H, P, L]
lib.omb_openssl_pending.argtypes = [H, ctypes.c_int32]
lib.omb_openssl_drain.argtypes = [H, ctypes.c_int32, P, L]
lib.omb_openssl_fault.argtypes = [H, ctypes.c_void_p, P, L]
for name in ("handshake", "free", "context_free"):
    getattr(lib, "omb_openssl_" + name).argtypes = [H]
# An empty directory of authorities, so that only those of the case count.
os.environ["SSL_CERT_DIR"] = work.name
os.environ["SSL_CERT_FILE"] = "/dev/null"
buffer = ctypes.create_string_buffer(1 << 16)
assert lib.omb_openssl_load(buffer, L(300)) == 0, buffer.value


def pump(a, b):
    n = lib.omb_openssl_drain(a, 0, buffer, len(buffer)) if lib.omb_openssl_pending(a, 0) else 0
    lib.omb_openssl_feed(b, buffer.raw[:n], n)
    return n


def handshake(case):
    roots, chain = "\n".join(case["trusted_certs"]).encode(), "\n".join([case["peer_certificate"], *case["untrusted_intermediates"]]).encode()
    key, name = case["peer_certificate_key"].encode(), case["expected_peer_name"]["value"].encode() + b"\0"
    server = lib.omb_openssl_server(chain, len(chain), key, len(key), None, 0, None, 0, 0)
    if server <= 0:
        return "unserved"
    client = lib.omb_openssl_client(roots, len(roots), None, 0, None, 0, None, 0, None, 0)
    if client <= 0:
        lib.omb_openssl_context_free(server)
        return "refused: roots"
    c = lib.omb_openssl_new(client, name, len(name), case["expected_peer_name"]["kind"] == "IP", None, 0)
    s = lib.omb_openssl_new(server, None, 0, 0, None, 0)
    result = "refused: name" if not c else None
    while result is None:
        done = lib.omb_openssl_handshake(c)
        moved = pump(c, s)
        if done == 1:
            result = "accepted"
        elif done == 0:
            numbers = (ctypes.c_int32 * 3)()
            n = lib.omb_openssl_fault(c, numbers, buffer, 200)
            result = f"refused: {numbers[0]} {buffer.raw[:n].decode()}" if numbers[0] else f"unserved: {buffer.raw[:n].decode()}"
        else:
            lib.omb_openssl_handshake(s)
            if pump(s, c) + moved == 0:
                result = "unserved: stuck"
    for handle in (c, s):
        if handle:
            lib.omb_openssl_free(handle)
    lib.omb_openssl_context_free(client)
    lib.omb_openssl_context_free(server)
    return result


def main():
    counts, out = collections.Counter(), {}
    for case in json.load(open(sys.argv[1]))["testcases"]:
        known = {"has-crl", "has-mldsa", "max-chain-depth"} & set(case["features"]) or case.get("crls")
        if case["validation_kind"] != "SERVER" or known or not case["expected_peer_name"] or not case.get("peer_certificate_key") or case["validation_time"]:
            counts["skipped"] += 1
            continue
        got = handshake(case)
        out[case["id"]] = got
        want = "accepted" if case["expected_result"] == "SUCCESS" else "refused"
        verdict = "unserved" if got.startswith("unserved") else "as expected" if got.startswith(want) else f"{got.split(':')[0]}, but the suite wants it {want}"
        counts[verdict] += 1
        if "suite" in verdict:
            print(case["id"], "|", got)
    print(dict(counts), "left alive:", lib.omb_openssl_live())
    if len(sys.argv) > 2:
        json.dump(out, open(sys.argv[2], "w"))


main()

# omb_openssl parity

This package has no upstream counterpart: omp gets TLS from Bun, which has BoringSSL inside. BoringSSL and OpenSSL have the same roots. The errors were compared with Bun 1.5.0 against the same servers.

## Differences from Bun

- **The library.** The system's OpenSSL 3 with the system's configuration, authorities and security level, not a copy inside the program. Bun trusts its own list of authorities unless told otherwise.
- **The handshake** looks like OpenSSL's, not like Bun's or Node's. That is meant: omb does not pass for another program. omp's Cowork transport and its cipher settings for Claude Code exist to do so and are not to be ported.
- **Two faults at once.** OpenSSL stops at the first, Bun reports the last. An expired certificate from an unknown authority is `UNABLE_TO_VERIFY_LEAF_SIGNATURE` here and `CERT_HAS_EXPIRED` there.
- **A chain through a certificate that is no authority** is `INVALID_CA` here and `UNABLE_TO_VERIFY_LEAF_SIGNATURE` in Bun.
- **Failed handshakes** have Bun's sentence followed by what OpenSSL says of the cause. Bun leaves the cause out.
- **Settings that are not usable** (a key of another certificate, a text that is no certificate, unknown ciphers) get a message that says so. Bun says `FailedToOpenSocket: Was there a typo in the url or port?`.
- **Resuming sessions** is left out. `omb_http` keeps connections open for the next request, which saves more.

As in Bun, a certificate without any alternative names is accepted for the name in its subject.

## Signatures

omp signs with WebCrypto. `sign_rs256` gives the same bytes as its `RSASSA-PKCS1-v1_5` with SHA-256, and `P256Key` the same form as its `ECDSA` with P-256 and SHA-256. Only `kty`, `crv`, `x`, `y` and `d` of a JSON Web Key are read and written, as omp stores them. Differences:

- An RSA key may also be in the older form `BEGIN RSA PRIVATE KEY`, which WebCrypto does not read.
- The errors name the cause. WebCrypto says `DataError` for all of them.

## Certificate chains: x509-limbo

The suite wants more refused than OpenSSL refuses. Of its 164 server cases with a key and no fixed date, run as real handshakes through this package against OpenSSL 3.0.13, 108 come out as the suite wants. 46 are accepted that it wants refused, 6 are refused that it wants accepted, and 4 have a certificate that OpenSSL will not serve.

Forged signatures, wrong names, missing or false authorities, broken path lengths and violated name constraints are refused. What is accepted against the suite's wish breaks a rule of form and needs an authority that is trusted already. Among them are the 21 cases that Blood's TLS also accepts; `limbo_tests.blood` lists each one with the reason and pins what happens. OpenSSL refuses 2 of them.

One is more than form: an authority that may not sign for `bar.example.com` can still sign `*.example.com`, and that certificate is accepted (`cve::cve-2025-61727` and `rfc5280::nc::nc-forbids-dnsname-wildcard-san`).

OpenSSL's strict mode would refuse 5 more of the 21. It is off, as OpenSSL has it, because it also refuses authorities without a key identifier, and authorities that companies made themselves often have none.

## Tests

13 tests of ours: both versions, 25 pairs of certificate and name in each, client certificates, ciphers, protocols, unusable settings, a server that starts the handshake again, a missing closing message, changed data, peers that speak something else, and giving up after every step. They count OpenSSL's objects and find none left. All pass under AddressSanitizer, which found both a leak and an overrun that were put in to try it.

6 tests of signatures: RS256 against the bytes of the `openssl` command, ES256 against the example of RFC 7515 and by verifying about 700 signatures, each kind of unusable key, and that nothing prints a private number.

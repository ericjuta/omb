# omb_openssl

TLS 1.2 and 1.3 by the OpenSSL 3 of the system, on buffers in memory, and signatures with private keys. `omb_http` builds its `Tls.Live` on it, so most code uses that and never this package.

```blood
let context = omb_openssl.Context.client(omb_openssl.Settings {})?
defer context.free()
let session = omb_openssl.Session.connect(context, "example.com", ["http/1.1"])?
// session.handshake(mut from_peer, mut for_peer), then seal, open and close.
```

- Contexts and sessions are linear: the compiler makes sure that each one is freed.
- A client always checks the chain, the dates, the purpose and the host name or address. No setting turns that off, and ciphers without a certificate are never offered.
- `Settings` has extra authorities, a client certificate with its key, and ciphers. An encrypted key is an error; nothing ever asks for a password.
- The handshake is OpenSSL's own, with the system's configuration. **Do not change it to look like another program.**
- `Context.server` is for tests and for tools that stand between a client and its server.

## Signatures

`sign_rs256(pem, data)` signs for a JSON Web Token with an RSA key. `P256Key` makes, reads and stores the keys of `ES256`, as DPoP needs them, and signs with r and s side by side, the form of WebCrypto and JSON Web Tokens. `verify_es256` checks such a signature.

```blood
let key = omb_openssl.P256Key.generate()?
defer key.free()
let signature = key.sign("header.claims")?
```

A key that cannot be used is refused with a `SignFault` that says why: a password, another type or curve, a point off the curve, or two halves that do not belong together. Nothing asks for a password. `P256Key` is linear, and `free` overwrites its private number.

## Why the library is loaded at run time

The build needs neither OpenSSL nor its headers, and the program does not name `libssl.so.3` as a library that it needs. With normal dynamic linking the system's loader would stop omb before its first line on a system without OpenSSL, with a message of its own. Instead `shim.c` opens `libssl.so.3` at first use. Where that fails, every secure connection ends with:

> omb needs OpenSSL 3 from the system for secure connections and cannot load it, so please install it (libssl.so.3: cannot open shared object file: No such file or directory)

Nothing else takes over. Everything that needs no TLS goes on working. `omb_openssl.missing()` gives the same sentence, for a program that wants to say it at its start.

Security updates of OpenSSL come from the system. A running omb keeps the version it has loaded until it is started again.

## Checks beside the tests

| | |
|---|---|
| `scripts/pkg test openssl --asan` | The tests under AddressSanitizer, which also finds memory that is not freed |
| `oracle/headers.sh` | Compares the declarations in `shim.c` with OpenSSL's headers (needs `libssl-dev`) |
| `oracle/missing.sh` | What happens without a usable `libssl.so.3` |
| `oracle/limbo.py limbo.json` | Runs all server cases of x509-limbo that have a key through `shim.c` |
| `fixtures/make.sh` | Makes the certificates again. They end in 2040 |

The keys in `fixtures/` belong to these certificates only. The keys of the authorities were not kept.

`fixtures/limbo.txt` has 45 cases of [x509-limbo](https://github.com/C2SP/x509-limbo) at revision `5a527272010712a5f27ba70eaacb3cc3e72f30cd`, under the Apache License 2.0 (`fixtures/LICENSE-x509-limbo`). Changed: only the certificates, keys and names were kept, in a plain text form.

`fixtures/sign_*.key` were made with the `openssl` command for the tests of signatures and belong to nobody. `sign_rsa.sig` is what `openssl dgst -sha256 -sign sign_rsa.key` gives for the text `header.claims`, in hexadecimal.

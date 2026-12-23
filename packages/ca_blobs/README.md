# omb_ca_blobs

Images and other large data that sessions keep outside their files, in the agent's `blobs` directory. A blob's name is the SHA-256 of its data, so the same data is stored once, and a file is never changed after it was written.

```blood
let blobs = BlobStore.new(omb_utils.get_blobs_dir(.None))
let put = blobs.put(bytes, .Some("png"))?      // writes the file, unless it is there and complete
let stored = put.reference()                    // `blob:sha256:<hash>`, for the session file
let data = resolve_base64(blobs, stored)?       // base64 again; the reference itself when the blob is gone
```

`externalize_base64` and `externalize_text` go from the data to the reference and leave a reference alone. With an extension there is a second name, `<hash>.png`, for programs that open files by it.

A blob is written under another name first and then renamed, so no reader sees a part of one. `is_blob_staging_name` tells such names; only a writer that was killed leaves one behind. Using an old blob again gives it a new time, because omp's cleanup deletes old blobs that no session names.

Text that names no valid hash is never made into a path.

`make_dirs` and `write_new_file` make directories and files with the permissions Node gives them.

Still missing: uploading images, sharing sessions and the pictures of `snapcompact`. See `PARITY.md`.

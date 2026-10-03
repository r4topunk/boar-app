# Vendored zstd decoder

- `zstddeclib.c`: zstd **v1.5.7** (tag `v1.5.7`, commit f8745da6ff1a), decoder only, amalgamated with the upstream script:
  `cd build/single_file_libs && ./create_single_file_decoder.sh` (python `combine.py`). sha256 `5eb38abe0a7eea13674b312a006df72002d4192f0f0b4d09e6f03fb927a1f3d0`.
- License: BSD (`LICENSE`), selected from zstd's BSD/GPLv2 dual license.
- Built settings baked in by upstream: no legacy formats, no asm (`ZSTD_DISABLE_ASM`), error strings stripped.

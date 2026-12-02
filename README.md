# Cutest Kitten Picture Showdown

[![Entry](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115.svg?repo=veneraxyz/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry-v1)](https://make.fun/competitions/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![Rank](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-rank.svg?repo=veneraxyz/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry-v1)](https://make.fun/competitions/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![Reward](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-reward.svg?repo=veneraxyz/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry-v1)](https://make.fun/competitions/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)

A tiny orange kitten with big glossy eyes sits in a woven basket on a warm rug,
watching a little purple butterfly while a red yarn ball waits beside it.
Caption: "hello, little one".

## How it works

`main.ts` draws the picture entirely in code — a small software canvas
(circles, ellipses, polygons, thick curves), a hand-written 5x7 bitmap font,
and a minimal PNG encoder — then writes one image to `/output/entry.png`
(or `$MAKEFUN_OUTPUT_DIR/entry.png`). No image data is embedded anywhere;
every pixel is generated procedurally at run time. Deterministic: the same
PNG bytes are produced on every run.

- Output: 1024x1024 PNG, ~132 KB (gate: max 1 MiB, max 1024x1024)
- Runtime: Node 22, stdlib only (`node:fs`, `node:path`, `node:zlib`)

## Run it

```sh
node main.ts
# writes /output/entry.png (or $MAKEFUN_OUTPUT_DIR/entry.png)
```

# P22 Cezanne Pro

`cezanne-pro.ttf` is an exact copy of the owner's `CezannePro.ttf`.
The site excludes the older `P22 Cezanne Regular.ttf`.

- Family: P22 Cezanne Pro; face: Regular (400, normal).
- SHA-256: `10779cdb3a7d5f8cc01f8a50a9cd82ccfdb2c8067ca16556c0124cc3112f8ca4`.
- [`../site-font.ts`](../site-font.ts) loads P22 with `next/font/local`.
  See the [design guide](../../DESIGN.md) for the current portfolio and CMS fonts.
- [`../site-font.css`](../site-font.css) sets the legacy font variables and
  disables synthetic bold and italic. It downloads nothing from Google.

## Use and verification

The font needs no separate installation or server. Follow the
[application setup](../../readme.md#requirements-and-local-development).
From the repository root, verify the unchanged original with:

```sh
shasum -a 256 app/fonts/cezanne-pro.ttf
```

The supplied folder had no licence text, and its preview/print embedding flag is
not evidence of a self-hosted webfont licence. Before the full-site rollout, the
owner explicitly confirmed the web-use licence and approved deployment of this
supplied font. That is not a general redistribution licence. No font
conversion/subsetting was performed. See the
[typography record](../../docs/site-expansion.md#typography-follow-up-2026-11-05).

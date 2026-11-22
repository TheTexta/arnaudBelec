# P22 Cezanne Pro

`cezanne-pro.ttf` is the owner's supplied `CezannePro.ttf`, copied byte-for-byte.
It supplies the site's shared local typeface; the older `P22 Cezanne Regular.ttf`
is not bundled.

- Family: P22 Cezanne Pro; face: Regular (400, normal).
- SHA-256: `10779cdb3a7d5f8cc01f8a50a9cd82ccfdb2c8067ca16556c0124cc3112f8ca4`.
- Delivery: [`../site-font.ts`](../site-font.ts) uses `next/font/local`, reused by
  public pages, photography, controls, native CMS and previews.
- [`../site-font.css`](../site-font.css) maps shared/legacy font variables and
  disables fabricated bold/italic faces. There are no Google font downloads.

## Use and verification

No separate installation or font server is needed: follow the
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
[typography record](../../docs/site-expansion.md#typography-follow-up--2026-11-05).

# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users and purpose

Visitors browse Arnaud Belec's photographs, watch films, explore fashion
collections and read his Journal. Arnaud edits the work and site settings
in a [private CMS](docs/custom-cms.md).

## Capabilities and constraints

- Photography opens at `/`. Keep links to `/photos` and `/photos/[filename]`
  working. The Index also links to Films, Fashion, Journal and Contact.
  Journal stays at `/blog`. Films and Fashion each have an index and detail pages.
- Preserve the photo upload workflow and Arnaud's Colour and B&W selections.
  Never infer a classification or desaturate originals. Unclassified work
  follows the curated edits in the main gallery.
- Sound starts off. Hovering never plays audio. Music requires an authorized
  recording from the owner.
- The garment viewer cycles through photographs. Selling DVDs or adding 3D
  reconstruction would require separate approval. Fashion has no shop.
- Keep the newsletter off by default. Require double opt-in and stop sending
  after unsubscribe. Get separate approval for the provider, sender and sends.
- Keep one Supabase login for Photographs, Journal, Videos, Fashion projects
  and Site settings. Check access on the server for every protected request.
  Arnaud's UUID allowlist is the default.
- Write in Lexical. Keep drafts, autosaves, previews and restored versions
  private until Arnaud publishes. Verify direct uploads before registration.
  Preserve existing work. Leave empty sections empty.
- Supabase handles identity and Postgres metadata. R2 stores CMS originals.
  Only current published references allow anonymous access to CMS media.
- Get separate approval for production migrations, configuration and deployment.

See the [portfolio guide](readme.md#reviewing-and-editing-the-portfolio)
for controls and the [design guide](DESIGN.md) for typography and layout.

## Evidence on hand

These records describe earlier designs. The December gallery replaced the
four-link homepage. The custom CMS replaced Payload 3.92.1 and the earlier
BlockNote editor.

- Arnaud chose `https://arnaudnaudbel.myportfolio.com/` for the original
  Journal and article preview. It paired geometric headings and tan accents
  with black backgrounds. He approved open-source alternatives. Using the
  Adobe fonts requires web rights.
- Album covers from Spotify playlist `7sEhYBYXqUw7BvapE6A5D3` inspired the
  muted pastels, grain, dithering and occasional blue and yellow highlights.
  The reference grants no rights to the artwork or music.
- On 2026-11-05 the owner chose P22 Cezanne Pro over Jost and Nunito.
  Only Regular 400 was supplied. The local font setup disabled synthesis.
  The owner reported 49 browser checks after increasing small text sizes
  without changing headings. Independent review covered that issue only.
  Earlier Jost and Nunito captures cannot verify P22. See the
  [font record](app/fonts/README.md) for the later web licence confirmation.
- The November homepage used four irregular links over Pavel Dobryakov's
  pink and yellow fluid simulation with a pastel blue background. The layout
  followed the nepobabies reference. Payload let Arnaud publish the three
  colours and four links together. Each link accepted text alone, a published
  thumbnail or a verified image. Reduced motion and browsers without WebGL
  used a static background. The page kept native scrolling and the cursor.
- The [homepage review](.impeccable/surfaces/homepage.md) covered source and
  synthetic screenshots only. At review time the migration, configuration,
  deployment, final builds, font rights and owner-selected images still needed
  separate checks. See the [November rollout](docs/full-site-rollout-20261107.md)
  for what followed.

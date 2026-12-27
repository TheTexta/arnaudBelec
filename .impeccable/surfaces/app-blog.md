---
version: 1
slug: "app-blog"
primary_target: "app/blog"
related_targets: ["app/admin", "components/cms", "app/(payload)"]
---

# Journal and administration

This brief covered `/blog`, article previews, `/admin/posts` and `/admin`.
It left public photographs, saved work, controls, uploads, publication and
recovery unchanged. See [the design guide](../../DESIGN.md) for current styles.

## Direction contract

**Native CMS exception (2026-11-04):** `/cms` now follows the separately approved
Dexter/Elliot monochrome admin direction: black/white/neutral greys, square controls,
compact native Payload layout, Automatic system theme plus remembered Light/Dark
overrides. The warm contract below continues to govern `/blog` and the private
article-preview canvas, not native administration. Public photograph pages and the
CMS-disabled photography admin remain unchanged. See the native-admin exception
in `DESIGN.md` and `components/cms/cms.css` for this narrower source authority.

**THESIS:** Use the colours and typography of Arnaud's Adobe Portfolio for the Journal and its editor.

**OWN-WORLD:** Set tan `#c69b69` headings and pale text on black. Reserve red for errors. Arnaud approved Jost titles and Nunito Sans controls in place of Futura PT and Proxima Nova. Do not copy Adobe fonts.

**STORY:** Arnaud signs in once to switch between Photographs and Journal. Show save status and recovery options. Only published entries appear to visitors.

**FIRST VIEWPORT:** A left-aligned name and right-aligned navigation frame a spacious journal title and list. Administration keeps familiar top navigation, a compact sign-in form or post list, and clearly separated writing/actions. The signature is the old site's tan geometric title against black, repeated consistently across both admin areas.

**FORM:** Follow the old site for layout. Keep the existing reading and editing workflows.

**FINISH:** Review the Journal and editor, record the result, update `DESIGN.md` and document the source of each image shipped with the site.

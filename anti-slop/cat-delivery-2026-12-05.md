# Stationary ASCII Cat: delivery check

The owner supplied [this Pinterest reference](https://pin.it/17JUTTxBk) and requested a colored ASCII conversion, cursor-tracking eyes, blinking, a completely stationary character and a push to main. The [anti-slop skill](https://github.com/miqdadbadjuber/anti-slop/blob/6437589dbe16b664f2f4e09ec93d66ab3452b3b5/skills/antislop/SKILL.md) remains active in the previously established during mode. This report covers version 23; the [previous report](delivery-2026-12-05.md) records Galaxy, Terra and the retirement of the former roaming Cat.

Reading this as: a browsing assistant for readers and people working on a page, in a detailed ASCII phone-app style, dial ENERGY 2 / RHYTHM 2 / MOTION 2. [DESIGN.md](../DESIGN.md) records the reference, composition, palette and motion decisions before implementation.

## Validation

- `npm test`: 102 passed, zero failures; 17 optional database suite entries skipped without a database URL.
- `npm run test:browser`: 280 cases exercised. The full run found one annual-review accent contrast issue; it was corrected with a deeper red. All other cases passed. All 51 affected checks then passed with `node --test --test-concurrency=2 tests/widget-redesign.test.js tests/widget-palette.test.js tests/widget-friendly.test.js tests/extension-browser.test.js`, including the previously failing component check. The accent now measures 4.76:1 over the review tint.
- `node --test tests/ascii-portrait.test.js`: five real-canvas checks passed, including byte-identical body/background pixels through tracking and blinking, separate switches, reduced motion, hidden views, source reuse and rendering budgets.
- Focused shared-widget and packaged-panel checks passed for real cursor tracking, saved settings and minimizing. Final preview checks use the actual bookmarklet, widget and local reference asset.
- `PAGEBOT_TEST_DATABASE_URL=... node --test tests/redesign.test.js`: five checks passed against isolated PostgreSQL. They verify version 23, the served bookmark, owner/account theme persistence and legacy preference handling. The temporary database was stopped afterwards.
- Shared-source compilation checks and `git diff --check` passed. The encoded bookmark is 62,862 bytes against the existing 65,536-byte limit. The bundled reference JPEG is 35,902 bytes.
- Final shared widget: 563,674 bytes, Brotli 130,696 bytes, gzip 161,269 bytes. These are local file-size measurements, not field performance scores.
- Inspected the reference, the phone interface, the four-theme picker, full-page composition and a closed-eye frame. [Phone](../docs/previews/cat.png), [full page](../docs/previews/cat-full-page.png), [picker](../docs/previews/appearance.png).

## Recorded interaction checks

| Control or state | Observed result |
| --- | --- |
| Cat theme | Applies blue surfaces, charcoal text and a red primary accent; saves to the account and restores at boot. The new preference ID does not reactivate the old roaming companion. |
| Four theme swatches | Clear, Winter, Galaxy and Cat apply their palettes and keep a selected radio state. The gallery uses two columns in a phone panel. |
| Actual cursor | Pupils follow the real cursor inside the app and, with a v23 bookmark, on the host page. Only eye pixels change; hat, head, body and stripes remain byte-identical. Click, input and scroll events do not animate the cat. |
| Eyes follow the cursor | Space or click toggles the switch; the saved value survives a fresh frame. Disabling it centers the gaze and stops host coordinate relaying. |
| Blink occasionally | Click toggles and saves blinking independently. The eyes close briefly and reopen to the same pixels; no idle drawing loop runs between blinks. |
| Reduced motion | Centers the eyes, stops tracking and blinking, and leaves no scheduled animation frames or blink timers. |
| Overlays and visibility | Opening Settings pauses the main portrait and coordinate relaying. Hidden/minimized views stop work; returning resumes it without a time jump. |
| Scene and detail | Match the theme selects the portrait for Cat; Santa cat portrait can also be selected explicitly. Standard, Fine and Ultra retain the reference composition; the source decodes once. |
| Appearance preferences | Dimming, softness, typography, text size, accents, transparency and uploads retain their existing saved behavior. Reset restores the new eye defaults with the existing appearance and pet defaults. Chats and sign-in remain intact. |
| Minimize and pet | Minimize opens the original pet; click restores the portrait and tracking. The original Cat, Red panda, Fox and Frog remain separate minimized companions. |
| Full page | The portrait gets the left region and the conversation/composer remain on the right. Floating mode keeps the character above the welcome. Both stay within their canvas and backing-store budgets. |
| Shared extension | The actual packaged panel and shared widget show the new palette, saved eye controls and stationary portrait. Its native header also relays cursor coordinates. |

## Limits

ASCII approximates a raster reference through character density and slightly quantized RGB colors; small panels show fewer details than full page. No source photograph is displayed behind the characters. Pinterest is not contacted by the running app.

Existing bookmarks receive the shared portrait and track the cursor inside Pagebot. Replacing the bookmark with v23 enables host-page tracking. The extension tracks within its panel and header, not in other pages. Native extension installation remains unavailable under the managed Chromium policy; the packaged bridge and DOM helpers run in a real browser with native API fixtures. No live model-provider or field Web Vitals result is claimed for this UI change.

## Mandatory delivery gate

Every status below is scoped to this change and supported by the source, recorded interactions, inspected captures or named tests above.

- R-02 PASS: added interface copy contains no em dash; source/reference names are preserved.
- R-03 PASS: phone widths 300, 390 and 720 with extra-large text and the wide full-page layout are checked for overflow and control sizing.
- R-17 PASS: no unsourced statistics were added; file sizes and test counts come from the local runs.
- R-18 PASS: no testimonials or fictional endorsements were added.
- R-23 PASS: the owner explicitly supplied the reference and requested this ASCII asset and its animations.
- R-24 PASS: no product navigation links were added; documentation links point to the supplied reference, source or committed previews and reports.
- R-25 PASS: the new opaque palette passes 4.5:1 text and 3:1 control-edge checks; the interface keeps protected reading and input surfaces.
- R-26 PASS: both new switches, the theme/scene choices and existing reset have observed, saved effects; no dummy controls were added.
- R-27 PASS: existing startup, empty, loading and error states remain; source decode failures report a usable alternative in Appearance.
- R-28 PASS: no FAQ or filler questions were added.
- R-32 PASS: native switches accept Space, theme swatches retain radio navigation and visible focus, and Settings retains Escape dismissal.
- R-33 PASS: product changes were written in source; the existing compiler copies the shared functions and consistency tests verify their output.
- R-34 PASS: all four theme palettes and shared settings are covered; the extension retains its opaque fallback for Clear.
- R-35 PASS: the actual widget, bookmarklet and packaged panel ran in Chromium, with the changed controls exercised as recorded above and page errors checked.
- R-36 PASS: no security, customer or field-performance claim was added; native installation and provider limitations are disclosed.
- R-37 PASS: the exact owner-provided reference and eye-only motion requirements are recorded in DESIGN.md before implementation.
- R-38 PASS: the portrait derives from the real supplied reference; fixture accounts in previews are test data, not product claims.
- R-39 PASS: controls have native buttons, visible labels, accessible switch names and state feedback; decorative canvases are hidden from assistive technology. Reduced motion and saved switches stop effects.
- R-40 PASS: sized canvases reserve their area, backing stores cap at two million pixels, the character field caps at 220 columns, and body/source caches avoid repeated conversion. Motion caps at 30 fps and stops when idle or hidden.
- R-01 PASS: blue, cream, charcoal and red come directly from the supplied illustration; deeper red preserves readable action contrast.
- R-04 PASS: existing task icons keep their meaning; no decorative icon set was added.
- R-06 PASS: the readable Inter interface remains cohesive; monospace is limited to aligning ASCII art.
- R-07 PASS: diagonal blue stripes reconstruct the actual reference background instead of adding a generic decorative grid.
- R-08 PASS: no decorative button arrows were added.
- R-09 PASS: no promotional badges were added; radio/switch states indicate real choices.
- R-10 PASS: adjustable softness affects art; no additional blurred reading surfaces were introduced.
- R-12 PASS: existing panel/menu elevation remains; ordinary theme surfaces and controls stay grounded.
- R-13 PASS: no decorative glow was added; gaze is expressed through pupil color/position and eyelids.
- R-14 PASS: the four previews are actual selectable themes; settings rows group functioning preferences.
- R-19 PASS: only the requested gaze and blink animate. No travel, bobbing, pouncing, head turn, typing or scroll animation exists in the new renderer.
- R-22 PASS: the illustration is the specific owner-selected cat, not a generic replacement mascot.
- Dials PASS: ENERGY 2 / RHYTHM 2 / MOTION 2 remain explicit in DESIGN.md and the Design Read.
- Consistency PASS: fine character art and eye-only motion share the existing quiet phone-app controls and reading surfaces.
- Focal point PASS: the portrait provides a contained welcome companion; the question/replies retain conversational hierarchy, and Settings foregrounds the selected category.
- Whitespace PASS: the phone portrait ends above the welcome; wide mode gives art and conversation separate regions.
- Accent PASS: a deeper Santa red marks actions and selections while ordinary labels use charcoal.
- Identity PASS: the supplied hat, cream eye rims and blue stripes survive the conversion, alongside Pagebot's page-shaped mark and theme-wide colors.
- Design Read PASS: the audience, ASCII visual language and dials were declared before the new implementation.
- C-1 PASS: major decisions have written reasons in DESIGN.md and the reference record.
- C-2 PASS: tracking, blinking, persistence, reset and host/panel coordinate relaying have direct interaction checks.
- C-3 PASS: the portrait, conversation, composer and grouped preferences follow their actual roles; no marketing sections were added.
- C-4 PASS: narrow/wide layouts, all themes, extra-large type, reduced motion, overlays and minimized states are covered.
- C-5 PASS: results are scoped to local tests and inspected captures; no unmeasured score or native installation is claimed.
- R-05 PASS: a contained portrait and side-by-side wide layout serve art and reading; settings retain their existing categories.
- R-11 PASS: existing control, message/menu and composer radii remain distinct; no new pill layers were added.
- R-15 PASS: Eyes follow the cursor, Blink occasionally and Santa cat portrait name the actual behavior.
- R-16 PASS: new copy describes concrete controls and limits without promotional buzzwords.
- R-20 PASS: composition and colors follow the exact supplied Pinterest illustration and the established Pagebot layout.
- R-21 PASS: the light blue Cat palette follows the illustration, Galaxy remains dark, Winter light, and Clear adapts to the host page.
- R-29 PASS: blue surfaces, charcoal text and a red action accent form the interface palette; cream remains part of the portrait.
- R-30 PASS: the supplied illustration is converted as requested; the app does not copy another product's interface.
- R-31 PASS: DESIGN.md records one-line reasons for color, placement, type, spacing, previews and restrained eye motion.

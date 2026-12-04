# Pagebot detailed ASCII: delivery check

The owner requested more detailed ASCII, better cursor reactions, a more complete interface and full-page coverage when useful. This supersedes the previous photographic treatment. The [anti-slop skill](https://github.com/miqdadbadjuber/anti-slop/blob/6437589dbe16b664f2f4e09ec93d66ab3452b3b5/skills/antislop/SKILL.md) remained active during implementation; no new mode or asset approval was needed for the explicitly requested conversion.

The subsequent version 19 request adds continuous autonomous Galaxy motion, removes Galaxy cursor reactivity, and gives Winter falling ASCII snow that melts at the cursor. That explicitly requested ambient motion replaces the earlier idle-only scene policy. A saved animation switch, reduced motion and hidden-view pausing keep it controllable. The layout and design dials remain the same.

Version 20 follows the owner's request to remove the simulated action cursor and show the background in floating conversations. The overlay, controls and action hooks are removed; legacy cursor preferences cannot restore them. Floating artwork remains visible around locally protected reading and input surfaces. The cat, real-pointer snow melting, approved page actions and original minimized pets remain intact.

Version 21 follows the new Galaxy motion reference: a tilted ASCII spiral with a bright, stationary nucleus, circulating arms and orbiting star clusters. Bounded shear gives the arms differential motion without winding them into rings over time. The violet references still supply the palette and grain. Galaxy remains independent of cursor input, and uploaded or alternate references retain their original composition. A lighter Galaxy fade reveals the nucleus while existing message, welcome and input backings protect reading. Motion controls, hidden-view pausing and reduced motion remain in force.

Reading this as: a browsing assistant for people reading and working on a page, in a detailed, interactive ASCII phone-app style, dial ENERGY 2 / RHYTHM 2 / MOTION 2. Reasons for color, layout, typography, spacing, surfaces, artwork and motion are in [DESIGN.md](../DESIGN.md).

## Verification and limits

- `npm test`: 98 passed; 17 PostgreSQL integration cases skipped because no test database is configured.
- `npm run test:browser`: 274 passed, zero failures or skips. The 29 `widget-phone` cases were also checked separately after bounding the spiral shear. Tests verify actual orbiting clusters, a stable nucleus, custom references, high-density Galaxy/Winter budgets, visible floating artwork, readable surfaces, cursor removal, approved page actions, saved preferences, pets and weather.
- Shared-renderer compilation and encoded-bookmark consistency checks passed; the bookmark is 62,195 encoded bytes against the 65,536-byte limit in the test.
- The measured version 21 HTML is 564,430 bytes, Brotli 130,903 bytes and gzip 161,593 bytes. These are file-size measurements; Lighthouse and field Web Vitals were not measured.
- Native unpacked-extension installation is unavailable in managed Chromium. The packaged bridge and page helper run in the real browser, including a host whose CSP blocks images; native API behavior uses runtime fixtures. Live model and database behavior is represented by fixtures here.

## Recorded interaction checks

| Control or state | Result and evidence |
| --- | --- |
| Winter, Galaxy, Cat, Clear | Theme-wide colors apply and save; theme previews draw actual ASCII. Palette, keyboard and responsive checks remain in `widget-palette`, `widget-settings`, `widget-redesign` and `widget-phone`. |
| Artwork selector, upload, removal | References decode offscreen into characters; custom reference data saves locally and survives a fresh frame. The upload button opens its real chooser. Invalid files/storage show feedback. `widget-phone`. |
| Character detail | Standard, Fine and Ultra save; switching Ultra to Standard measurably reduces character columns. `widget-phone`. |
| Galaxy motion and cursor independence | At a controlled clock, two actual canvases remain pixel-identical even when only one receives real-pointer, click and programmatic input. Their pixels change autonomously over time. `widget-phone`. |
| Galaxy spiral and uploaded references | Painted star clusters travel over 20 pixels in three seconds while the bright nucleus stays within four pixels. Pausing freezes the canvas and empties its animation queue. An uploaded reference still fills its original rectangular scene. `widget-phone`; inspected frames at zero, three and six seconds. |
| Winter snowfall and melting | Actual snow glyph positions advance; a stationary cursor intercepts a later falling flake. The flake becomes a fading dot and disappears, without moving the forest. `widget-phone`. |
| Animation and cursor controls | Ambient on/off saves across a fresh frame. Snow can keep falling with melting disabled. Galaxy's cursor and strength controls stay off/unavailable. Cat's short glyph reactions still settle while idle. `widget-phone`. |
| Reduced motion, hidden state, settings overlays | Effects remain still or pause; the original minimized pet takes over without a scene loop. `widget-phone`, `widget-pet`, `widget-startup`. |
| Wide/high-density scene | Backing store remains at most two million pixels and columns stay within the budget. `widget-phone`. |
| ASCII Cat | Its visible canvas reports character rendering with over 500 sampled glyphs. Gaze, clicks, input and scroll react; clicks pass through to page controls. Size, visibility and reactions save. `widget-phone`. |
| Cat bridge and navigation recovery | Bounded reference data fits the existing 60 KB request cap; the host needs no image request. Missing artwork restores once; stale replies cannot multiply retries. `extension-browser`, `extension-runtime`. |
| Full-page toolbar button and settings switch | Fill the host viewport, use a two-part composition at wide sizes and preserve the floating dimensions. The saved view survives a new frame. `widget-phone`. |
| Full-page minimize/restore | The selected pet appears in its small frame; restoring returns to full-page view. `widget-phone`, original pet tests. |
| Full-page versus screenshot selection | Temporary screenshot full-screen mode leaves the saved full-page state intact. Docking exits full-page mode. `widget-phone` and existing screenshot/annotation suites. |
| Older bookmarks | Receive the new local ASCII scene/cat; the old raster page companion is switched off and unavailable expand controls stay hidden. `widget-phone`. |
| Floating conversation backdrop | A real bookmarklet screenshot comparison verifies visible artwork in the conversation gap. Messages and the input box retain their own reading surfaces. [Inspected capture](../docs/previews/floating-chat.png); `widget-phone`. |
| Fonts, size, accent and reset | Preferences persist; accent reset and appearance reset work. Removing obsolete cursor preferences preserves other saved settings. `widget-phone`. |
| Removed action cursor and actual page actions | The overlay and controls remain absent even with legacy cursor settings. Streaming, approval cards, confirmed page clicks, form edits and minimize/restore still work. `widget-phone`. |
| Existing settings, chat, files, permissions and pets | Existing feature suites exercise category navigation, keyboard dismissal, account forms, history, PDFs, annotations, page-action confirmations and pet behavior. |

## Mandatory delivery gate

Each PASS is scoped to this shared-interface update and backed by the source, inspected preview captures, or the recorded browser checks above.

### Hard gates

- R-02 PASS: added interface copy and documentation were scanned for em dashes; none were introduced.
- R-03 PASS: narrow and wide layouts, large text, header/appearance tap targets, full-page composition and overflow are covered by browser assertions.
- R-17 PASS: no unsourced statistics were added to the product; existing quota values still come from account responses.
- R-18 PASS: no testimonials, invented customers or profile photos were added.
- R-23 PASS: conversion uses the owner's supplied references and explicitly requested ASCII direction; existing artwork attribution remains.
- R-24 PASS: settings, history, PDFs and full-chat destinations remain real and exercised; unavailable full-page controls stay hidden on older hosts.
- R-25 PASS: theme text and edge contrast tests cover Winter, Galaxy, Cat and Clear; ASCII is decorative and kept behind protected reading surfaces.
- R-26 PASS: the interaction record verifies changed controls and the removed overlay; confirmed page actions still operate the host, and appearance settings affect actual rendering.
- R-27 PASS: welcome, loading, errors, invalid uploads, storage failure, banners and quota states remain covered by browser tests.
- R-28 PASS: no FAQ or template question section was added.
- R-32 PASS: native controls, visible focus, theme/category keyboard navigation, pet Enter/Space and Escape dismissal remain tested.
- R-33 PASS: features were edited in their HTML/CSS/JS sources; the existing compiler copies the shared renderer functions and consistency tests verify the output.
- R-34 PASS: all shipped themes retain their complete palettes, settings and reading surfaces; Clear and its extension fallback remain tested.
- R-35 PASS: the actual browser widget, bookmarklet helpers and packaged extension bridge ran; Galaxy has painted-cluster motion and stable-nucleus checks, inspected timed frames and updated interface captures. The floating backdrop keeps its pixel-comparison regression.
- R-36 PASS: no security, compliance, speed or customer claim was invented; file-size measurements and test limitations are explicit.
- R-37 PASS: the owner's latest reference requests more visible Galaxy motion; the Design Read and DESIGN.md record the tilted spiral, orbiting stars, preserved violet palette and bounded motion before implementation.
- R-38 PASS: no realistic fake product data was added; screenshots use identified fixture accounts and art derives from the supplied references.
- R-39 PASS: changed controls are native, named, labelled and keyboard-operable; state/focus/disabled feedback remains visible, motion has saved controls, and the app retains language, title and landmarks.
- R-40 PASS: this explicitly requested ASCII composition uses sized canvas slots rather than displaying a raster hero; backing stores and character counts are bounded and no blocking third-party script was added.

### Purpose gates

- R-01 PASS: slate, violet and blue-grey ink come from the references and theme palettes; the fade separates artwork from reading, as documented in DESIGN.md.
- R-04 PASS: the corner-frame icon represents a real expand/restore action; existing task-specific header/composer icons keep their functions.
- R-06 PASS: Inter remains the readable interface font; monospace is required to align ASCII cells, rather than to imitate a terminal.
- R-07 PASS: Winter and Cat reconstruct supplied scenes; Galaxy follows the latest reference's tilted spiral composition, using the earlier violet references for grain and color. The character field has a specific subject rather than a generic grid.
- R-08 PASS: arrows keep their existing send/navigation meaning and are not added to ordinary prompts.
- R-09 PASS: no promotional badge was added; pressed and switch states represent actual saved behavior.
- R-10 PASS: softness affects only the character art; no stack of blurred panels was introduced.
- R-12 PASS: the host panel and menus retain separation where needed; ordinary reading and control surfaces stay grounded.
- R-13 PASS: Cat uses brief glyph reactions and Winter dissolves falling snow; focus rings remain functional and no looping colored glow was added.
- R-14 PASS: prompts remain task rows and settings group related controls; theme previews are relevant artwork choices, not filler cards.
- R-19 PASS: the owner explicitly requested ambient Galaxy motion and snowfall. Galaxy's new swirl uses bounded shear and at most 96 orbiting glyphs, with the existing frame cap, saved pause control, reduced-motion support and hidden-view pausing. It ignores cursor input and Cat's brief reactions still settle.
- R-22 PASS: the ASCII cat is connected directly to the requested reference and companion role; no generic decorative illustration was added.

### Liveliness

- Dials PASS: ENERGY 2 / RHYTHM 2 / MOTION 2 are explicit in the Design Read and DESIGN.md.
- Consistency PASS: detailed art, Galaxy's circulating arms and small falling snow characters add theme-specific personality while controls and reading surfaces remain steady.
- Focal point PASS: the welcome question leads the empty conversation, replies lead an active conversation and the selected category leads settings.
- Whitespace PASS: floating conversation gaps reveal the scene while message and input backings protect text; full-page mode gives art and conversation separate areas.
- Accent PASS: each theme has one deliberate action/selection accent and related art ink; ordinary labels keep neutral foregrounds.
- Identity PASS: reference-based character scenes, the expressive ASCII cat, the page-shaped mark and theme-wide palettes identify Pagebot across surfaces.
- Design Read PASS: the detailed ASCII direction and dials were declared and written before the main interface changes.

### Craftsmanship and quality locks

- C-1 PASS: major visual choices have one-line reasons in DESIGN.md.
- C-2 PASS: the new detail/effects/full-page controls produce observed changes and the existing feature suites remain in use.
- C-3 PASS: the composition follows artwork, browsing and conversation needs; it adds no marketing or dashboard filler.
- C-4 PASS: narrow/wide layouts, all themes, large text, errors, saved settings, reduced motion and keyboard behavior are covered by the recorded checks.
- C-5 PASS: no testimonial or performance score was fabricated; fixture data and unmeasured field performance are disclosed.
- R-05 PASS: full-page art/conversation regions have distinct jobs; settings and prompts retain their content-driven structure.
- R-11 PASS: control, message/menu and composer radii remain distinct; ASCII does not add extra pill/card layers.
- R-15 PASS: controls name actual actions, including Make ASCII from a picture, Cursor reactions and Use the full page.
- R-16 PASS: new copy describes concrete actions rather than promotional AI buzzwords.
- R-20 PASS: the supplied winter scene and cat are reconstructed in characters; Galaxy's tilted spiral follows its new motion reference. Coherent palettes and the existing full-page composition retain the app's identity.
- R-21 PASS: Winter/Cat stay light, Galaxy stays dark, and Clear adapts to the host; user theme choice remains functional.
- R-29 PASS: each palette stays within related neutral tones and one accent; character shading uses related ink levels rather than unrelated colors.
- R-30 PASS: this follows the owner's references and ASCII direction; it does not clone a named commercial app.
- R-31 PASS: color, layout, typography, spacing, surfaces, imagery, iconography and motion have written reasons.

## Previews and installation

- [Full-page ASCII layout](../docs/previews/full-page.png)
- [Floating conversation](../docs/previews/floating-chat.png)
- [Winter](../docs/previews/winter.png), [Galaxy](../docs/previews/galaxy.png), [Cat](../docs/previews/cat.png)
- [Appearance settings](../docs/previews/appearance.png)

Reload Pagebot for version 20's cursor removal and floating backdrop; these shared-interface changes do not require replacing the bookmark or extension. Re-add the version 18 or newer bookmark and reload the host page, or reload the updated extension, for the ASCII page companion. The full-page control is a bookmarklet feature; Chrome's native side panel keeps its existing full-chat link. Older installations still get ASCII inside Pagebot. The minimized pets keep their original pixel sprites, while theme scenes, theme previews and the moving reference cat use ASCII. Existing screenshots and PDFs remain normal user content.

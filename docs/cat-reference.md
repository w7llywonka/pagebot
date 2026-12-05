# Stationary Cat reference

The owner supplied [this Pinterest short link](https://pin.it/17JUTTxBk) and explicitly requested a faithful, colored ASCII conversion with tracking eyes, blinking and no character movement.

The public link resolved to an illustration of a charcoal cat wearing a red Santa hat, with cream eye outlines, blue-black pupils and blue diagonal stripes. The pin's public image metadata identified [the reference JPEG](https://i.pinimg.com/736x/ad/e1/6c/ade16c2aecb234902cc41046f31cdcad.jpg). A local copy is bundled as `public/assets/wallpapers/santa-cat.jpg`, solely as the conversion source; the visible portrait and preview contain colored ASCII glyphs.

The renderer preserves the reference composition and samples its RGB colors with small quantization. It caches the hat, body and background. Only glyphs inside two reference-calibrated eye masks change: large blue-black pupils track the real cursor, and charcoal eyelids briefly close. There are no body transforms, roaming, pouncing, head turns, click, typing or scroll reactions. Small panels naturally show less detail than full-page mode.

# Fovyn V2.4 — Brand preservation and revised design proposal

**Status:** visual approval pending, 4 December 2026. Branding revision only. No production application or native code, data, or asset masters changed.

## Authority and original assets

The existing design direction is documented in [Forest V1 approved reference package](forest-v1-reference/README.md), [V1 UX and brand amendment](forest-v1-reference/FOREST_FIRST_HOME_AMENDMENT.md), and [Forest Master Specification](FOVYN_FOREST_MASTER_SPECIFICATION_V1.md). The reference package explicitly says that generated wordmarks or growing-F variations in historical concept boards **are not authoritative**. The approved existing organic growing-F is authoritative, the case is **Fovyn**, the tagline is **Grow More Good Days.**, and the previously approved Forbair charcoal/warm-stone/forest-green/moss/ restrained-lime visual system is unchanged. The legacy `forbair-` asset filenames are not a competing public identity; do not rename or replace them unnecessarily.

| Asset / implementation | Finding and proposal |
| --- | --- |
| `public/brand/forbair-mark.png` | Approved standalone transparent full-colour growing-F, 1254×1254 RGBA. Reuse unchanged; downsample only for delivery. The dark lower half reads well against warm stone; a compact stone tile protects legibility on dark application surfaces. |
| `public/brand/forbair-app-icon-charcoal.png` | Existing charcoal icon, 1254×1254 RGB, in the current web manifest and social/Apple touch configuration. Keep as the canonical web/PWA icon treatment. |
| `public/brand/forbair-app-icon.png` | Existing transparent icon alternative, 1254×1254 RGBA. Preserve as an alternate archived source. |
| `public/brand/forbair-app-icon-safe.png` | Existing warm-stone icon variant, 1254×1254 RGB, useful for light contexts. Do not swap the live PWA icon in Phase A. |
| `public/brand/forbair-app-icon-soil.png` | Existing soil-brown alternative, 1254×1254 RGB. Preserve; not another active accent or proposed module identity. |
| `public/brand/favicon/` | Raster master and 16, 32, 48, 64, 96, 192 and 512px favicon variants, using the same growing-F. `index.html` references the existing favicon sizes, Apple touch and social image. |
| `android-companion/app/src/unified/res/drawable-nodpi/fovyn_unified_icon.png` | Existing unified Android icon, 192×192 transparent RGBA, used by unified manifest `android:icon`. Same branded mark, distinct platform packaging. Preserve current app ID, icon source and signing; future alignment may use approved charcoal art and platform-compliant mask/insets only after verified native release. |
| `src/main.tsx` `Mark`, `src/auth.css` | Current approved mark is embedded in app chrome. The existing sign-in lockup renders **Fovyn** in Georgia serif with approved tagline and the mark, not a separate wordmark image. Reuse that typography rather than introducing a new wordmark. `src/styles.css` loads Manrope for functional UI. |
| `public/manifest.webmanifest`, `index.html` | Existing theme and background `#17191b`, Fovyn name/tagline, charcoal app icon, favicon and mobile metadata. Retain. |
| Native startup / theming | Unified manifest inherits `Theme.FovynHealth`; main `themes.xml` uses `#F7F6F1` system bars, moss `#486A44`, light status icons setting. `UnifiedActivity.kt` uses warm-stone root/error panel, small loading progress bar and secure recovery. No separate bespoke splash asset was found in the unified resources. The revised startup example is a visual state, not a new timed splash or auth change. |
| Existing Forest / Canopy concept references | `docs/forest-v1-reference` boards and `public/forest/icons/canopy.svg` retain earlier approved art direction, but the brand override explicitly rejects generated logo variants. `docs/localisation-policy.md` preserves the term The Canopy. Keep archived, do not activate navigation or visual rendering. |

All actual mark, charcoal icon, alternate icon and Android/favicon images were visually inspected. Canonical source images and legacy board files remain unmodified.

## Revised identity treatment

The [revised visual design](v24-screen-proposals.html) adds an identity sheet, actual image assets, a compact branded Today header, sign-in example, desktop sidebar, native startup and future Canopy relationship. All metrics and example books are illustrative; prototype buttons cannot change account data.

1. **Fovyn as the master brand:** approved growing-F + current Georgia wordmark; Georgia limited to lockups and brand moments, Manrope/system sans for navigation, controls and readable metrics. Use the tagline sparingly on sign-in/brand sheet, not every module.
2. **Charcoal + warm stone + forest:** existing `#17191B` canvas, `#F4F2ED` stone/light touchpoint, `#173F34` forest and `#0D3028` deep forest, `#486A44` moss (native existing accent), `#B6D64B` lime for primary actions/current state. New supporting neutrals are subordinate, not a new visual identity. Warm stone tile protects the original full-colour mark on charcoal rather than recolouring it. No UI gradients except the logo's existing artwork.
3. **Mobile Today:** compact 32px mark tile and 25px wordmark within the existing date/header structure; greeting underneath. Account remains distinct. Other modules use functional titles and do not repeat the logo. The five positions and configurable middle modules are unchanged. Site and mobile share the same functional icon family and forest/lime selected treatment; active states additionally use shape/underline and `aria-current`.
4. **Authentication:** established warm-stone background, small growing-F and serif lockup with tagline, forest-green primary action, simple form. The existing login/create-account and session restoration/error/sign-in-again paths remain intact; this page is a design example only, and does not collect credentials.
5. **Desktop/web:** compact deep-forest sidebar with subtle mark/name at its top, page titles separate. Native launch uses the same brand on true loading/recovery states, not an artificial delay. Keep unified Android companion untouched until a separate warranted signed UI-only native release; no ingestion changes.
6. **Future iOS:** use same name, approved mark, icon treatment and semantic tokens with platform-specific safe areas/icons. iOS build is not part of this release. Do not claim present iOS support or distribute an icon derivative without appropriate platform review.
7. **Future Canopy:** a named Fovyn experience beneath the master brand. The growth metaphor already lives in the growing-F and tagline; it does not need a separate logo, palette, forest hero, decorative tree or current nav entry. The draft relationship is an identity example only. The roadmap remains V2.14, and archived Forest/Trees and existing data stay untouched.

Sample calculated contrast (palette alone): warm stone/charcoal 15.76:1; secondary/surface 7.31:1; secondary/raised 6.00:1; lime/charcoal 10.67:1; forest/lime 7.07:1; forest/warm stone 10.45:1; lime/selected nav 6.74:1. Original authentication tagline's #607C2E on stone is only 4.25:1; prefer existing moss for small tagline text in the revised proposal, preserving the brand family. Full rendered accessibility and native device testing remain release gates.

## Approval boundary

No UI implementation, roadmap feature activation, app release, database change, authentication behavior, Health Connect ingestion, writer change, APK rebuild or paid AI action is authorized by this draft. Await approval of the revised identity and retained compact navigation/layout direction before Phase B.

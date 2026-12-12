# Meadow • school-os

![school-os in Sunlit Apricot](media/github.png)

school-os is a free, open-source platform where students, families, teachers and staff can find classes, grades, attendance, messages and records in one place. The five soft petals make the product feel approachable. Their precise spacing keeps the flower clear at small sizes.

Use Meadow for the project, documentation and public materials. Each school keeps its own identity in the app and on its documents. The symbol stands alone if the [working name changes](https://github.com/Today20092/school-os/issues/13).

## Choose a file

| Use | Start here |
| --- | --- |
| Website, document or email | [Horizontal SVG](svg/horizontal-sunlit.svg) or [transparent PNG](png/horizontal-sunlit.png) |
| Narrow space | [Stacked logo](svg/stacked-sunlit.svg) |
| Small space or avatar | [Symbol](svg/symbol-sunlit.svg) or [square profile image](icons/avatar.png) |
| Name next to an existing symbol | [Wordmark](svg/wordmark-sunlit.svg) |
| Dark surface | [Colour with white lettering](svg/horizontal-reverse.svg) or [solid white](svg/horizontal-white.svg) |
| Photocopy or engraving | [Solid black](svg/horizontal-black.svg) or [grayscale](svg/horizontal-gray.svg) |
| Printer | [Vector PDFs](print/) in colour, black and white. White artwork needs a dark substrate. Proof the RGB colours with the printer before a long run. |
| Social and GitHub previews | [1200 × 630](media/social.png), [1280 × 640](media/github.png) or [1500 × 500 banner](media/banner.png) |
| Presentation | [Cover](media/cover.png) and [content background](media/slide.png), both 1920 × 1080. Leave the bottom 200 px clear. |

The [SVG masters](svg/) contain outlined type and editable paths. [PNGs](png/) share their names. The [media folder](media/) includes editable SVGs alongside the raster exports. Edit a copy of the master and keep the aspect ratio locked.

## Sunlit Apricot

| Role | sRGB | Placement |
| --- | --- | --- |
| Deep apricot | `#C34E21` | Top petal |
| Tangerine | `#ED752E` | Side pair |
| Sunlight | `#FFAD56` | Lower pair |
| Ink | `#242329` | Wordmark and body text |
| Paper | `#FFF8EE` | Warm canvas |

Use [the palette](palette.json) for artwork. Keep body text in ink on paper or white. The lighter petals lose contrast as text on white. App controls follow the [design system](../docs/design-system.md) and each school's accent.

## Placement and type

- Keep the darkest petal upright. Preserve the five identical paths, spaced 72° apart around (48, 48) on a 96-unit square. Avoid shadows, gradients, outlines and recolouring. Only the decorative petals in media backgrounds may bleed off an edge.
- Leave a quarter of the flower width clear on every side. For the wordmark alone, leave half the letter height. Allow at least 120 px for the horizontal logo, 96 px for stacked or wordmark, and 16 px for the symbol. Use 24 px or larger where space permits.

### Typography

Use the outlined Rubik Bold wordmark in the [horizontal master](svg/horizontal-sunlit.svg). Its lettering uses −0.03 em tracking. Keep the artwork upright and the Latin name in its original order in right-to-left layouts.

| Role | Typeface | Weight |
| --- | --- | --- |
| Wordmark, page titles and section headings | Rubik | 700 |
| Buttons, student names and key values | Geist | 600 |
| Navigation and labels | Geist | 500 |
| Body copy, dates, scores and descriptions | Geist | 400 |
| Arabic text | Noto Sans Arabic | Match the role at natural spacing |

The interface follows this table ([design system](../docs/design-system.md#type)). Keep numbers aligned in grade tables with tabular figures. In the interface studies, page titles use 27 px (24 px on phones) and section headings use 18 px. Keep the type hierarchy consistent in light and dark themes.
- Give a linked logo the destination name, such as “school-os home”. When adjacent text already names the product, use empty alternative text for the decorative flower.

## App and browser icons

The [icon folder](icons/) contains ready-to-use artwork. The app serves copies of the browser and home-screen icons from `apps/web/public`.

- Browsers can use the [SVG symbol](svg/symbol-sunlit.svg) or [multi-size ICO](icons/favicon.ico) at 16, 32 and 48 px. Transparent square PNGs range from 16 to 512 px.
- Use `icon-192.png` and `icon-512.png` for ordinary web app icons. The matching `maskable-` files have an opaque white background with space for cropping.
- Use `apple-touch-icon.png` at 180 px and `ios.png` at 1024 px. Both have square corners for system masking.
- Pair the 432 px `android-foreground.png` with a solid white background for an adaptive icon. Keep both layers centred.

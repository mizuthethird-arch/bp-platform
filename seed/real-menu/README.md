# The real menu of the bar

`menu.csv` is not here yet: the bar has not given its menu. Until then the stack shows the demo menu of `seed/demo/menu.csv`, which is an example and not the carta of the bar. Its allergen sheet comes out marked as a demo. **DEMO, pendiente de confirmar.**

## How to fill it

Copy `seed/demo/menu.csv` here as `menu.csv`, delete the lines below the first one and write one line per size of a dish. Save it as CSV with commas, in UTF-8.

| Column | What to write |
| --- | --- |
| `category` | Section of the carta in Spanish: Raciones |
| `category_gl` | The same section in Galician. Empty: the Spanish one is shown |
| `product` | Name of the dish in Spanish. Lines with the same name are sizes of one dish |
| `product_gl` | Name of the dish in Galician |
| `variant` | Size: Media, Entera or Única |
| `price_cents` | Price with VAT, in cents: 1150 is 11,50 € |
| `allergens` | What the dish contains, separated by spaces. `ninguno` when it contains none |
| `traces` | What it may contain because of the kitchen. Empty when there is nothing |
| `es` | Description in Spanish |
| `gl` | Description in Galician |

The second and later sizes of a dish may leave empty every column except `category`, `product`, `variant` and `price_cents`.

Allergen codes: `gluten`, `crustaceos`, `huevo`, `pescado`, `cacahuetes`, `soja`, `leche`, `frutos_secos`, `apio`, `mostaza`, `sesamo`, `sulfitos`, `altramuces`, `moluscos`.

An empty `allergens` cell is refused, so a dish that nobody has checked is never shown as safe.

## How to load it

```powershell
make seed
```

With `menu.csv` in this folder, `make seed` also loads it and archives the dishes that are not in the file. A wrong line stops the load before anything changes, and every problem is listed with its line. Loading it again puts back the prices and texts of the file, so after the opening change them in the panel or in the file, not in both.

Then print the allergen sheet, which the bar checks and signs:

```powershell
make allergen-sheet
```

The PDF is `e2e/artifacts/allergens.pdf`. File the signed copy as `docs/legal/allergens-<date>.pdf`.

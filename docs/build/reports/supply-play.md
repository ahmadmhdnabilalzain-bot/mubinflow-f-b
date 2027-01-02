# A day in the store room, played in the browser

Played on the production build with `stage-5` joined, as a store keeper (the owner approving the count, the recipe and month end), on a phone and a desk, in English and Arabic. Two branches on one server.

## The day

Order of chicken, tomato, oil and buns. Delivery: one box of chicken short, one tray of buns crushed, tomato at AED 40 instead of 25. 3 kg chicken and no buns to the other branch, which took in 2.5 kg. Full count on the phone with the line down. Waste, a staff meal, 2 kg tomato sauce. The bun taken out of the recipe, two dishes sold and paid. Month end.

## Quantities and money, by hand against the screens and the books

Every step agreed to the gram and the fils. At the end:

| | By hand | The product |
| --- | --- | --- |
| Marina shelves (chicken 105.30, buns 43.50, oil 115.20, tomato 61.60, sauce 17.76) | AED 343.36 | AED 343.36 |
| Other branch (chicken 2.5 kg) | AED 45.00 | AED 45.00 |
| Books, food and drink in stock | AED 388.36 | AED 388.36 |
| Goods received, no bill yet | AED 425.00 | AED 425.00 |
| Waste, staff meals, cost of sales | 9.00, 3.68, 6.36 | 9.00, 3.68, 6.36 |
| Stock differences (short transfer 9.00, count 8.60) | AED 17.60 | AED 17.60 |

## Faults found and fixed

| Fault | Now | Test |
| --- | --- | --- |
| An earlier delivery showed only a date, an amount and "Some refused" (open fault 118, receiving) | Opened, it says what came, what was sent back and why | `purchasing.test.ts` "what the receiving screen knows", `e2e/purchasing.spec.ts` |
| A delivery or order typed by hand left the price empty although the supplier's price list had it (137) | Pack and price are filled in for whoever may see prices | the same |
| "Choose File / No file chosen" in English on Arabic screens (waste photo, delivery note) | A button in the screen's language | `e2e/stock.spec.ts` "the photo buttons speak Arabic" |
| A count could be sent with an item left uncounted without a word | The screen says how many, and that they stay as the books have them | the same |

## Seen and not changed

- Earlier deliveries of a supplier bill (the other half of 118) still show date and amount only.
- The store keeper cannot see which dishes are sold out (138): a permission of the menu, for whoever owns it.
- Pack names are typed in one language (223); an Arabic screen shows them as typed.
- The bill form and the bill reader still use the browser's own file button.
- No scale, barcode scanner or camera was tried; the photo button was not tried on a real phone.

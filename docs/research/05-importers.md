# Column names other systems publish

Used by `apps/web/src/features/setup/columns.ts` to match a file's headings by themselves. Read on 2 January 2027
through web search only: the four help sites could not be opened from the build session, so nothing here was checked
against a page or a real file.

| System | File | Names seen | Source |
| --- | --- | --- | --- |
| Loyverse | Items | Handle, SKU, Name, Category, Cost, Price, Track stock, In stock, Low stock, Average cost | [The meaning of columns](https://support.loyverse.com/en/articles/1776481-the-meaning-of-columns-in-the-export-import-sheet), [Exporting and importing items](https://help.loyverse.com/help/importing-and-exporting) |
| Loyverse | Customers | none from Loyverse itself; a forum post names Customer name, Email, Points balance, Note | not used as a source; those names are matched anyway |
| Foodics | Products | name, sku, category_reference, price, cost, barcode, description, preparation_time, calories, is_sold_by_weight | [Importing Products in Bulk](https://help.foodics.com/hc/en-us/articles/4404348287250-Importing-Products-in-Bulk) |
| Foodics | Customers, stock, suppliers | no column names reachable | |
| Sapaad | all | no public description reachable | |
| Petpooja | all | no public description reachable | |

`category_reference` is a code for a category, not its name, so it is not matched to the menu section: the person
chooses.

Open: one real export from each system settles all of this in minutes.

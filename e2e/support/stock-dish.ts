import { execFileSync } from 'node:child_process'

/**
 * Puts one dish on a live menu, straight into the test database: the catalog module has no endpoints to create
 * menus yet. Returns the dish id.
 */
export function addDish(companyId: string, name: string, nameAr: string, priceFils: number) {
  const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
  const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
  const [menu, section, item, link] = Array.from({ length: 4 }, () => crypto.randomUUID())
  const sql = `
    insert into catalog.menu (id, company_id, brand_id, name, status)
      select '${menu}', '${companyId}', id, 'Main menu', 'live' from identity.brand where company_id = '${companyId}' limit 1;
    insert into catalog.section (id, company_id, menu_id, name) values ('${section}', '${companyId}', '${menu}', 'Mains');
    insert into catalog.item (id, company_id, brand_id, name, name_ar, price_fils, allergens_confirmed)
      select '${item}', '${companyId}', brand_id, '${name}', '${nameAr}', ${Math.trunc(priceFils)}, true
      from catalog.menu where id = '${menu}';
    insert into catalog.section_item (id, company_id, section_id, item_id, position)
      values ('${link}', '${companyId}', '${section}', '${item}', 1);`
  execFileSync('psql', [`postgres://mubinflow:mubinflow@${host}/${db}`, '-v', 'ON_ERROR_STOP=1', '-qc', sql])
  return item ?? ''
}

/** A dish changed in the cloud and in a venue at once, as the exchange between the two writes it down. */
export function addClash(companyId: string, dishId: string, kept: object, dropped: object) {
  const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'
  const db = process.env.MF_E2E_DB ?? 'mubinflow_e2e'
  const version = (change: object) => `to_jsonb(i) || '${JSON.stringify(change)}'::jsonb`
  const sql = `
    insert into platform.sync_conflict (company_id, table_name, row_id, kept, dropped, reason)
      select '${companyId}', 'catalog.item', i.id, ${version(kept)}, ${version(dropped)}, 'both_changed'
      from catalog.item i where i.id = '${dishId}';`
  execFileSync('psql', [`postgres://mubinflow:mubinflow@${host}/${db}`, '-v', 'ON_ERROR_STOP=1', '-qc', sql])
}

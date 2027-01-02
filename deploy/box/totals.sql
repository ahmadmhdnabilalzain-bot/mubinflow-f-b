-- What a restored backup must hold, exactly: one line each, "name|figure". Run by the database's owner, who sees every
-- company. The same query is run when the backup is made, from the same snapshot, and on the restored copy.
select 'rows.' || table_schema || '.' || table_name as name,
       (xpath('/row/c/text()', query_to_xml(
         format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text as figure
  from information_schema.tables
 where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')
union all select 'sales.invoices_total_fils', coalesce(sum(total_fils), 0)::text from tax.invoice
union all select 'sales.vat_fils', coalesce(sum(vat_fils), 0)::text from tax.invoice
union all select 'payments.amount_fils', coalesce(sum(amount_fils), 0)::text from payments.payment
union all select 'payments.tips_fils', coalesce(sum(tip_fils), 0)::text from payments.payment
union all select 'stock.quantity_milli', coalesce(sum(qty), 0)::text from stock.movement
union all select 'stock.value_micro', coalesce(sum(value_micro), 0)::text from stock.movement
union all select 'ledger.debit_fils', coalesce(sum(debit_fils), 0)::text from ledger.line
union all select 'ledger.credit_fils', coalesce(sum(credit_fils), 0)::text from ledger.line
order by 1;

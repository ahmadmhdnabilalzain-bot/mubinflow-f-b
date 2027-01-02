-- The goods a catering event took out of stock, and what else it cost.
alter table segments.event add column goods_taken_at timestamptz;
alter table segments.event add column goods_line_ids uuid[] not null default '{}';
alter table segments.event add column other_cost_fils bigint not null default 0 check (other_cost_fils >= 0);

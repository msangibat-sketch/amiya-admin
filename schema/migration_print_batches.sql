-- Printer batches: which books went to the China printer in which order,
-- what it cost, and where the shipment is. Used by the dashboard's
-- Printing page. Already applied on Dec 9, 2026; kept here as the record.
--
-- print_batches       one row per printer order (e.g. 261206-335261222510196)
-- print_batch_items   the books in it; order_number has no foreign key on
--                     purpose, so a deleted order still shows up in the check
-- print_check         "needs attention" list for the Printing page
-- print_batches_overview  one line per batch with its book count and names

create table if not exists public.print_batches (
  id bigint generated always as identity primary key,
  printer_order_no text unique,
  sent_date date not null,
  cny numeric(10,2),
  mnt_paid numeric(12,2),
  tracking_no text,
  shipped_date date,
  arrived_date date,
  cargo_mnt numeric(12,2),
  notes text,
  created_at timestamptz not null default now()
);
create table if not exists public.print_batch_items (
  id bigint generated always as identity primary key,
  batch_id bigint not null references public.print_batches(id) on delete cascade,
  order_number text,
  printer_name text,
  pages int,
  is_reprint boolean not null default false,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists print_batch_items_order_number_idx on public.print_batch_items(order_number);
create index if not exists print_batch_items_batch_id_idx on public.print_batch_items(batch_id);

alter table public.print_batches enable row level security;
alter table public.print_batch_items enable row level security;
drop policy if exists "Authenticated users can do everything" on public.print_batches;
create policy "Authenticated users can do everything" on public.print_batches for all
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');
drop policy if exists "Authenticated users can do everything" on public.print_batch_items;
create policy "Authenticated users can do everything" on public.print_batch_items for all
  using (auth.role() = 'authenticated') with check (auth.role() = 'authenticated');

create or replace view public.print_check with (security_invoker = true) as
-- 1. paid (or free) orders since Nov 1, 2026 that are in no print batch
select 'paid_not_sent'::text as issue, o.order_number, o.child_name, o.status::text as status,
       null::text as printer_order_no, (o.created_at at time zone 'Asia/Ulaanbaatar')::date as since,
       'Order is not pending payment but is not in any print batch' as detail
from public.orders o
where o.created_at >= '2026-10-31 16:00+00'
  and o.status::text <> 'pending_payment'
  and o.order_number not ilike 'test%'
  and not exists (select 1 from public.print_batch_items i where i.order_number = o.order_number and not i.is_reprint)
union all
-- 2. in a batch, but the order is deleted or still unpaid
select case when o.id is null then 'sent_order_missing' else 'sent_not_paid' end, i.order_number,
       coalesce(o.child_name, i.printer_name), o.status::text, b.printer_order_no, b.sent_date,
       case when o.id is null then 'Order is in a print batch but no longer exists in orders'
            else 'Order is in a print batch but still pending payment' end
from public.print_batch_items i
join public.print_batches b on b.id = i.batch_id
left join public.orders o on o.order_number = i.order_number
where not i.is_reprint and (o.id is null or o.status::text = 'pending_payment')
union all
-- 3. same order printed in two batches (not marked as reprint)
select 'sent_twice', i.order_number, max(i.printer_name), null, string_agg(coalesce(b.printer_order_no, b.sent_date::text), ', '),
       min(b.sent_date), 'Order appears in more than one batch'
from public.print_batch_items i join public.print_batches b on b.id = i.batch_id
where not i.is_reprint and i.order_number is not null
group by i.order_number having count(*) > 1
union all
-- 4. no tracking number 7+ days after sending
select 'no_tracking', null, null, null, b.printer_order_no, b.sent_date, 'No tracking number 7+ days after sending'
from public.print_batches b
where b.tracking_no is null and b.arrived_date is null and b.sent_date < current_date - 7
union all
-- 5. shipped but not arrived in UB 21+ days after sending
select 'not_arrived', null, null, null, b.printer_order_no, b.sent_date, 'Tracking ' || b.tracking_no || ' not marked as arrived in UB 21+ days after sending'
from public.print_batches b
where b.tracking_no is not null and b.arrived_date is null and b.sent_date < current_date - 21;

create or replace view public.print_batches_overview with (security_invoker = true) as
select b.*, count(i.id) as books,
       string_agg(coalesce(o.child_name, i.printer_name), ', ' order by i.id) as names
from public.print_batches b
left join public.print_batch_items i on i.batch_id = b.id
left join public.orders o on o.order_number = i.order_number
group by b.id;

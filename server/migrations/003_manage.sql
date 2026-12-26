-- A supplier with a history is taken off the list, not deleted, so that old records keep its name.
alter table aog.suppliers add column removed_at timestamptz;

-- The sample suppliers brought their own ids, so new ones must start after them.
select setval(pg_get_serial_sequence('aog.suppliers', 'id'), coalesce(max(id), 1), max(id) is not null) from aog.suppliers;

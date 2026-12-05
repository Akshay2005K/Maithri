begin;

alter table public.profiles drop constraint valid_destination;
alter table public.profiles add constraint valid_destination check (
  (destination_city is null and move_date is null) or
  (destination_city is not null and move_date is not null and
    char_length(btrim(destination_city)) between 1 and 100)
);

commit;

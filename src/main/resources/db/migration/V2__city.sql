-- The servers that are running, and where the others can reach them.
create table servers (
  name text primary key,
  url text not null,
  seen_at timestamptz not null
);

-- Zones 0 to 11 are parts of the city. Number 12 is the simulation, which also has one owner.
-- The epoch grows with every new owner, so a server that lost a zone without noticing is refused.
create table zones (
  zone int primary key,
  owner text,
  epoch bigint not null default 0,
  lease_until timestamptz not null default '-infinity'
);
insert into zones (zone) select generate_series(0, 12);

create table settings (
  id int primary key check (id = 1),
  drivers int not null default 1200,
  -- New passengers per second.
  demand numeric(4, 1) not null default 8,
  rush_hour boolean not null default false,
  rain boolean not null default false
);
insert into settings (id) values (1);

create table closed_streets (street int primary key);

create table drivers (
  id int generated always as identity primary key,
  account_id uuid unique references accounts,
  name text not null,
  kind text not null check (kind in ('AUTO', 'CAB')),
  plate text not null,
  rating numeric(2, 1) not null default 4.8,
  status text not null default 'OFFLINE'
    check (status in ('OFFLINE', 'FREE', 'OFFERED', 'BUSY')),
  trip_id uuid,
  x real not null,
  y real not null,
  junction int not null,
  -- Where a real driver without a passenger wants to go.
  goal int
);
create index drivers_online on drivers (status) where status <> 'OFFLINE';

create table quotes (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts,
  kind text not null,
  pickup int not null,
  dropoff int not null,
  surge numeric(3, 1) not null,
  fare_paise int not null,
  meters int not null,
  seconds int not null,
  expires_at timestamptz not null
);

create table trips (
  id uuid primary key default gen_random_uuid(),
  -- Null for simulated passengers.
  rider_id uuid references accounts,
  rider_name text not null,
  quote_id uuid unique,
  kind text not null,
  zone int not null,
  pickup int not null,
  dropoff int not null,
  surge numeric(3, 1) not null,
  fare_paise int not null check (fare_paise > 0),
  meters int not null,
  seconds int not null,
  status text not null default 'SEARCHING' check (status in ('SEARCHING', 'OFFERED', 'ASSIGNED',
    'ARRIVED', 'RIDING', 'COMPLETED', 'CANCELLED', 'UNSERVED')),
  driver_id int references drivers,
  offer_until timestamptz,
  requested_at timestamptz not null default now(),
  picked_up_at timestamptz,
  ended_at timestamptz,
  stars int check (stars between 1 and 5)
);
-- The last line of defence: whatever the program does, a driver has one trip at a time,
-- and so has a passenger.
create unique index one_trip_per_driver on trips (driver_id)
  where status in ('OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING');
create unique index one_trip_per_rider on trips (rider_id)
  where status in ('SEARCHING', 'OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING');
create index trips_open on trips (zone, status)
  where status in ('SEARCHING', 'OFFERED', 'ASSIGNED', 'ARRIVED', 'RIDING');
create index trips_requested on trips (requested_at);
create index trips_ended on trips (ended_at);
create index trips_rider on trips (rider_id, requested_at desc) where rider_id is not null;
create index trips_driver on trips (driver_id, ended_at desc);

create table trip_events (
  id bigint generated always as identity primary key,
  trip_id uuid not null references trips on delete cascade,
  status text not null,
  driver_id int,
  at timestamptz not null default now()
);
create index trip_events_trip on trip_events (trip_id, id);

-- Who has already said no to a trip and shouldn't be asked again.
create table refusals (
  trip_id uuid not null references trips on delete cascade,
  driver_id int not null,
  primary key (trip_id, driver_id)
);

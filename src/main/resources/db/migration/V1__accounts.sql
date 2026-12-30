create table accounts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  name text not null,
  password_hash text not null,
  role text not null check (role in ('RIDER', 'DRIVER', 'CONTROLLER')),
  created_at timestamptz not null default now()
);
create unique index accounts_email on accounts (lower(email));

create table sign_in_attempts (
  email text primary key,
  attempts int not null,
  window_ends_at timestamptz not null
);

-- The tables Spring Session expects.
create table spring_session (
  primary_id char(36) primary key,
  session_id char(36) not null unique,
  creation_time bigint not null,
  last_access_time bigint not null,
  max_inactive_interval int not null,
  expiry_time bigint not null,
  principal_name varchar(254)
);
create index spring_session_expiry on spring_session (expiry_time);
create index spring_session_principal on spring_session (principal_name);

create table spring_session_attributes (
  session_primary_id char(36) not null references spring_session on delete cascade,
  attribute_name varchar(200) not null,
  attribute_bytes bytea not null,
  primary key (session_primary_id, attribute_name)
);

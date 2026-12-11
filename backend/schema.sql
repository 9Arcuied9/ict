CREATE SCHEMA IF NOT EXISTS inspection;

CREATE TABLE IF NOT EXISTS inspection.defects (
    defect_id bigint PRIMARY KEY CHECK (defect_id > 0),
    damage_class text NOT NULL CHECK (btrim(damage_class) <> ''),
    lat double precision CHECK (lat BETWEEN -90 AND 90),
    lon double precision CHECK (lon BETWEEN -180 AND 180),
    first_seen timestamptz,
    last_seen timestamptz,
    observation_count integer NOT NULL CHECK (observation_count > 0),
    heading double precision CHECK (heading BETWEEN 0 AND 360),
    road_side text,
    crop text,
    CHECK ((lat IS NULL) = (lon IS NULL)),
    CHECK (first_seen <= last_seen)
);

CREATE TABLE IF NOT EXISTS inspection.observations (
    defect_id bigint NOT NULL REFERENCES inspection.defects (defect_id),
    trip_id text NOT NULL CHECK (btrim(trip_id) <> ''),
    event_id text NOT NULL CHECK (btrim(event_id) <> ''),
    damage_class text NOT NULL CHECK (btrim(damage_class) <> ''),
    captured_at timestamptz,
    lat double precision CHECK (lat BETWEEN -90 AND 90),
    lon double precision CHECK (lon BETWEEN -180 AND 180),
    peak_s double precision CHECK (peak_s >= 0 AND peak_s < 'Infinity'::float8),
    gps_quality text,
    decision text,
    PRIMARY KEY (defect_id, trip_id),
    CHECK ((lat IS NULL) = (lon IS NULL))
);

CREATE TABLE IF NOT EXISTS inspection.images (
    defect_id bigint PRIMARY KEY REFERENCES inspection.defects (defect_id),
    crop text NOT NULL,
    jpeg bytea NOT NULL
);

CREATE TABLE IF NOT EXISTS inspection.work_orders (
    defect_id bigint PRIMARY KEY REFERENCES inspection.defects (defect_id),
    recommendation text NOT NULL CHECK (char_length(btrim(recommendation)) BETWEEN 1 AND 800),
    priority text CHECK (priority IN ('常规', '优先', '紧急')),
    rationale text NOT NULL CHECK (char_length(btrim(rationale)) BETWEEN 1 AND 600),
    quantity_note text NOT NULL,
    status text NOT NULL DEFAULT '待审核' CHECK (status = '待审核'),
    model text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

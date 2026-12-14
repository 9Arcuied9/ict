CREATE TABLE IF NOT EXISTS inspection.processed_trips (
    trip_id text PRIMARY KEY,
    defect_ids bigint[] NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now()
);

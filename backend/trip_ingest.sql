CREATE TABLE IF NOT EXISTS inspection.processed_trips (
    trip_id text PRIMARY KEY,
    defect_ids bigint[] NOT NULL,
    completed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE inspection.processed_trips
    ADD COLUMN IF NOT EXISTS video_sha256 bytea,
    ADD COLUMN IF NOT EXISTS duplicate_of text REFERENCES inspection.processed_trips (trip_id);

CREATE UNIQUE INDEX IF NOT EXISTS processed_trips_video_sha256
    ON inspection.processed_trips (video_sha256) WHERE video_sha256 IS NOT NULL;

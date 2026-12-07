-- Use counting (step 9, G9; docs/backend-security.md, section 6): how many use reports one device
-- sent in an hour. The device id is a random id the game makes and keeps; only its SHA-256 hash is
-- stored, so nothing here can be turned back into a device. A bucket is the start of an hour in
-- milliseconds since 1970 (UTC). A bucket older than a day is dropped by whatever counts next.
CREATE TABLE `use_device_buckets` (
	`device_hash` text NOT NULL,
	`bucket` integer NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`device_hash`, `bucket`),
	CONSTRAINT `use_device_buckets_count_not_negative` CHECK (`count` >= 0)
);
--> statement-breakpoint
CREATE INDEX `use_device_buckets_bucket_idx` ON `use_device_buckets` (`bucket`);

-- Retrying a failed cache purge (docs/backend-security.md, section 7: "A failed purge is retried by
-- a job and reported to the error tracker"). A purge that did not go through (Cloudflare refused it,
-- was not reachable, or took too long) is written here by the program that asked for it; the job
-- `purge-retry` (`jobs/purge-retry.ts`) tries it again later and deletes the row when it works or when
-- it has been tried the last time. Written to the data file, not kept in memory, so a restart between
-- the failure and the retry loses nothing. `paths` is a JSON list of the API's own paths
-- (`/tanks/<id>`): no name, no Discord id, no address, no token. Times are milliseconds since 1970.
-- `attempts` counts the retries made so far (0 for a purge that has only failed once).
CREATE TABLE `purge_failures` (
	`id` text PRIMARY KEY NOT NULL,
	`paths` text NOT NULL,
	`failed_at` integer NOT NULL,
	`attempts` integer NOT NULL,
	`next_attempt_at` integer NOT NULL,
	CONSTRAINT `purge_failures_attempts_not_negative` CHECK (`attempts` >= 0)
);
--> statement-breakpoint
CREATE INDEX `purge_failures_due_idx` ON `purge_failures` (`next_attempt_at`);

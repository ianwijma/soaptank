-- The feedback rate limit (decisions 21 and 86): one row for each report that was about to become an
-- issue. `address_hash` is the HMAC-SHA256 of the sender's address with a server secret, in hex: no
-- address is stored. `created_at` is milliseconds since 1970. Rows older than 24 hours are deleted
-- by each insert (`routes/feedback.ts`). A new table: nothing that exists changes.
CREATE TABLE `feedback_hits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`address_hash` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `feedback_hits_address_idx` ON `feedback_hits` (`address_hash`,`created_at`);
--> statement-breakpoint
CREATE INDEX `feedback_hits_created_idx` ON `feedback_hits` (`created_at`);

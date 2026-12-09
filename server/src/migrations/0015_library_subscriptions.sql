-- The account's subscriptions (step 9, workstream G, "Library"; decision 185): the workshop tanks a
-- player is subscribed to, so they follow the player to other devices like the own tanks do
-- (decision 168). A row holds a reference only: the tank, the version the player holds, the newest
-- version they have seen, and the date of the weekly pack the tank came in with (null for a tank
-- they chose). The code, the name and the figures come from the workshop itself, so the account
-- keeps no copy of a tank. The held weekly pack is not a row of its own: it is the tanks that carry
-- a pack date. They stay with a soft-deleted account and go with a full erasure (decision 82).
-- Added to a database that already holds data: no existing table changes.
CREATE TABLE `library_subscriptions` (
	`user_id` text NOT NULL,
	`tank_id` text NOT NULL,
	`version` integer NOT NULL,
	`seen_version` integer NOT NULL,
	`pack` text,
	`created_at` integer NOT NULL,
	`changed_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `tank_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tank_id`) REFERENCES `tanks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tank_id`, `version`) REFERENCES `tank_versions`(`tank_id`, `version`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `library_subscriptions_version_known` CHECK (`version` >= 1),
	CONSTRAINT `library_subscriptions_seen_from_held` CHECK (`seen_version` >= `version`),
	CONSTRAINT `library_subscriptions_pack_is_a_day` CHECK (`pack` IS NULL OR (length(`pack`) = 10 AND `pack` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'))
);
--> statement-breakpoint
CREATE INDEX `library_subscriptions_user_idx` ON `library_subscriptions` (`user_id`, `created_at`);

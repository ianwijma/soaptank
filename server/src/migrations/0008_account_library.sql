-- The account library (step 9, G18; docs/backend-security.md, section 9): the private tanks of an
-- account, a name and a tank code each, never shown to anybody else. They stay with a soft-deleted
-- account (a person who returns gets them back, decision 81) and go with a full erasure (decision 82).
CREATE TABLE `library_tanks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `library_tanks_name_not_empty` CHECK (length(`name`) > 0)
);
--> statement-breakpoint
CREATE INDEX `library_tanks_user_idx` ON `library_tanks` (`user_id`, `created_at`);

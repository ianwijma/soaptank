CREATE TABLE `bans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`given_at` integer NOT NULL,
	`given_by` text,
	`reason` text,
	`ended_at` integer,
	`ended_by` text,
	`removed_at` integer,
	`removed_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`given_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ended_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`removed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `bans_removal_is_whole` CHECK ((`removed_at` IS NULL) = (`removed_by` IS NULL)),
	CONSTRAINT `bans_end_has_a_time` CHECK (`ended_by` IS NULL OR `ended_at` IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `bans_user_idx` ON `bans` (`user_id`, `given_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `bans_one_active_per_user` ON `bans` (`user_id`) WHERE `ended_at` IS NULL;
--> statement-breakpoint
INSERT INTO `bans` (`user_id`, `given_at`) SELECT `id`, `banned_at` FROM `users` WHERE `banned_at` IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER `bans_never_deleted` BEFORE DELETE ON `bans`
BEGIN
	SELECT RAISE(ABORT, 'a ban is never erased');
END;
--> statement-breakpoint
CREATE TRIGGER `bans_only_marks` BEFORE UPDATE ON `bans`
WHEN NEW.`id` IS NOT OLD.`id` OR NEW.`user_id` IS NOT OLD.`user_id` OR NEW.`given_at` IS NOT OLD.`given_at`
	OR NEW.`given_by` IS NOT OLD.`given_by` OR NEW.`reason` IS NOT OLD.`reason`
	OR (OLD.`ended_at` IS NOT NULL AND (NEW.`ended_at` IS NOT OLD.`ended_at` OR NEW.`ended_by` IS NOT OLD.`ended_by`))
	OR (OLD.`removed_at` IS NOT NULL AND (NEW.`removed_at` IS NOT OLD.`removed_at` OR NEW.`removed_by` IS NOT OLD.`removed_by`))
BEGIN
	SELECT RAISE(ABORT, 'a ban only ever gets its end and its removal mark');
END;
--> statement-breakpoint
ALTER TABLE `users` ADD `report_blocked_at` integer;

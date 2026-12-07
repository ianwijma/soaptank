-- The community data (plan, section 4: users, tanks and their versions, reports, use counters,
-- packs, moderation log). Times are whole milliseconds since 1970 (UTC). A day is 'YYYY-MM-DD'
-- (UTC). Flags are 0 or 1. Ids are text made by `newId`. Migrations are written by hand and only
-- ever added: a change to the data is a new file, never an edit of an old one.
--
-- Rules the database itself keeps, so no route can break them (plan: "Nothing is ever erased",
-- "Versions never change"): rows of tanks, versions, packs, pack entries, users and the moderation
-- log cannot be deleted; a published version's code, marks, note and time cannot change; the log
-- only ever gets the one "undone" mark; a tank's owner never changes; a pack entry never changes
-- except that its publisher handle can be erased (account deletion erases personal details for
-- good, also in packs built before).
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`discord_id` text,
	`handle` text COLLATE NOCASE,
	`role` text DEFAULT 'player' NOT NULL,
	`banned_at` integer,
	`created_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT `users_role_known` CHECK (`role` IN ('player', 'moderator', 'owner')),
	CONSTRAINT `users_deleted_keeps_no_personal_data` CHECK (`deleted_at` IS NULL OR (`discord_id` IS NULL AND `handle` IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_discord_id_unique` ON `users` (`discord_id`);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_handle_unique` ON `users` (`handle`);
--> statement-breakpoint
CREATE TABLE `tanks` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`latest_version` integer NOT NULL,
	`hidden_from_publisher_page` integer DEFAULT 0 NOT NULL,
	`removed_at` integer,
	`removed_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`removed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`id`, `latest_version`) REFERENCES `tank_versions`(`tank_id`, `version`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT `tanks_name_not_empty` CHECK (length(`name`) > 0),
	CONSTRAINT `tanks_hidden_is_flag` CHECK (`hidden_from_publisher_page` IN (0, 1)),
	CONSTRAINT `tanks_removal_is_whole` CHECK ((`removed_at` IS NULL) = (`removed_by` IS NULL))
);
--> statement-breakpoint
CREATE INDEX `tanks_owner_idx` ON `tanks` (`owner_id`);
--> statement-breakpoint
CREATE INDEX `tanks_created_idx` ON `tanks` (`created_at`);
--> statement-breakpoint
CREATE INDEX `tanks_updated_idx` ON `tanks` (`updated_at`);
--> statement-breakpoint
CREATE TABLE `tank_versions` (
	`tank_id` text NOT NULL,
	`version` integer NOT NULL,
	`code` text NOT NULL,
	`usable_as_enemy` integer NOT NULL,
	`usable_by_player` integer NOT NULL,
	`change_note` text,
	`published_at` integer NOT NULL,
	`tier` integer NOT NULL,
	`stats` text NOT NULL,
	`stats_version` integer NOT NULL,
	PRIMARY KEY(`tank_id`, `version`),
	FOREIGN KEY (`tank_id`) REFERENCES `tanks`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `tank_versions_version_from_one` CHECK (`version` >= 1),
	CONSTRAINT `tank_versions_marks_are_flags` CHECK (`usable_as_enemy` IN (0, 1) AND `usable_by_player` IN (0, 1)),
	CONSTRAINT `tank_versions_tier_known` CHECK (`tier` BETWEEN 1 AND 8),
	CONSTRAINT `tank_versions_code_not_empty` CHECK (length(`code`) > 0)
);
--> statement-breakpoint
CREATE INDEX `tank_versions_tier_idx` ON `tank_versions` (`tier`);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`tank_id` text NOT NULL,
	`version` integer,
	`reporter_id` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	`handled_by` text,
	`handled_at` integer,
	`outcome` text,
	FOREIGN KEY (`tank_id`) REFERENCES `tanks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tank_id`, `version`) REFERENCES `tank_versions`(`tank_id`, `version`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`handled_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `reports_outcome_known` CHECK (`outcome` IN ('confirmed', 'dismissed')),
	CONSTRAINT `reports_handling_is_whole` CHECK ((`handled_at` IS NULL) = (`handled_by` IS NULL) AND (`handled_at` IS NULL) = (`outcome` IS NULL))
);
--> statement-breakpoint
CREATE INDEX `reports_tank_idx` ON `reports` (`tank_id`);
--> statement-breakpoint
CREATE INDEX `reports_open_idx` ON `reports` (`handled_at`, `created_at`);
--> statement-breakpoint
CREATE TABLE `use_runs` (
	`run_id` text NOT NULL,
	`tank_id` text NOT NULL,
	`version` integer NOT NULL,
	`kind` text NOT NULL,
	`counted_at` integer NOT NULL,
	PRIMARY KEY(`run_id`, `tank_id`),
	FOREIGN KEY (`tank_id`, `version`) REFERENCES `tank_versions`(`tank_id`, `version`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `use_runs_kind_known` CHECK (`kind` IN ('chosen', 'pack'))
);
--> statement-breakpoint
CREATE INDEX `use_runs_counted_idx` ON `use_runs` (`counted_at`);
--> statement-breakpoint
CREATE TABLE `use_counts` (
	`tank_id` text NOT NULL,
	`version` integer NOT NULL,
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`tank_id`, `version`, `day`, `kind`),
	FOREIGN KEY (`tank_id`, `version`) REFERENCES `tank_versions`(`tank_id`, `version`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `use_counts_kind_known` CHECK (`kind` IN ('chosen', 'pack')),
	CONSTRAINT `use_counts_day_is_a_date` CHECK (`day` GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT `use_counts_count_not_negative` CHECK (`count` >= 0)
);
--> statement-breakpoint
CREATE INDEX `use_counts_kind_day_idx` ON `use_counts` (`kind`, `day`);
--> statement-breakpoint
CREATE TABLE `packs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`week` text NOT NULL,
	`per_tier` integer NOT NULL,
	`built_at` integer NOT NULL,
	CONSTRAINT `packs_per_tier_positive` CHECK (`per_tier` >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `packs_kind_week_unique` ON `packs` (`kind`, `week`);
--> statement-breakpoint
CREATE TABLE `pack_entries` (
	`pack_id` text NOT NULL,
	`tier` integer NOT NULL,
	`rank` integer NOT NULL,
	`tank_id` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`publisher_handle` text,
	`code` text NOT NULL,
	PRIMARY KEY(`pack_id`, `tier`, `rank`),
	FOREIGN KEY (`pack_id`) REFERENCES `packs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tank_id`, `version`) REFERENCES `tank_versions`(`tank_id`, `version`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `pack_entries_tier_known` CHECK (`tier` BETWEEN 1 AND 8),
	CONSTRAINT `pack_entries_rank_from_one` CHECK (`rank` >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pack_entries_tank_unique` ON `pack_entries` (`pack_id`, `tank_id`);
--> statement-breakpoint
CREATE INDEX `pack_entries_tank_idx` ON `pack_entries` (`tank_id`);
--> statement-breakpoint
CREATE TABLE `moderation_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`report_id` text,
	`note` text,
	`created_at` integer NOT NULL,
	`undone_at` integer,
	`undone_by` text,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`report_id`) REFERENCES `reports`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`undone_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `moderation_log_action_known` CHECK (`action` IN ('tank_removed', 'tank_restored', 'user_banned', 'user_unbanned', 'moderator_appointed', 'moderator_removed', 'report_confirmed', 'report_dismissed')),
	CONSTRAINT `moderation_log_target_known` CHECK (`target_type` IN ('tank', 'user', 'report')),
	CONSTRAINT `moderation_log_undo_is_whole` CHECK ((`undone_at` IS NULL) = (`undone_by` IS NULL))
);
--> statement-breakpoint
CREATE INDEX `moderation_log_actor_idx` ON `moderation_log` (`actor_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `moderation_log_target_idx` ON `moderation_log` (`target_type`, `target_id`);
--> statement-breakpoint
CREATE TRIGGER `users_never_deleted` BEFORE DELETE ON `users`
BEGIN
	SELECT RAISE(ABORT, 'users are never deleted: erase the personal details instead');
END;
--> statement-breakpoint
CREATE TRIGGER `tanks_never_deleted` BEFORE DELETE ON `tanks`
BEGIN
	SELECT RAISE(ABORT, 'tanks are never erased: remove them instead');
END;
--> statement-breakpoint
CREATE TRIGGER `tanks_owner_fixed` BEFORE UPDATE OF `owner_id` ON `tanks`
WHEN NEW.`owner_id` <> OLD.`owner_id`
BEGIN
	SELECT RAISE(ABORT, 'a tank keeps the account that published it');
END;
--> statement-breakpoint
CREATE TRIGGER `tank_versions_never_deleted` BEFORE DELETE ON `tank_versions`
BEGIN
	SELECT RAISE(ABORT, 'published versions are never erased');
END;
--> statement-breakpoint
CREATE TRIGGER `tank_versions_never_change` BEFORE UPDATE OF `tank_id`, `version`, `code`, `usable_as_enemy`, `usable_by_player`, `change_note`, `published_at` ON `tank_versions`
WHEN NEW.`tank_id` IS NOT OLD.`tank_id` OR NEW.`version` IS NOT OLD.`version` OR NEW.`code` IS NOT OLD.`code`
	OR NEW.`usable_as_enemy` IS NOT OLD.`usable_as_enemy` OR NEW.`usable_by_player` IS NOT OLD.`usable_by_player`
	OR NEW.`change_note` IS NOT OLD.`change_note` OR NEW.`published_at` IS NOT OLD.`published_at`
BEGIN
	SELECT RAISE(ABORT, 'a published version never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `packs_never_deleted` BEFORE DELETE ON `packs`
BEGIN
	SELECT RAISE(ABORT, 'packs are kept for good');
END;
--> statement-breakpoint
CREATE TRIGGER `packs_never_change` BEFORE UPDATE ON `packs`
BEGIN
	SELECT RAISE(ABORT, 'a built pack never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `pack_entries_never_deleted` BEFORE DELETE ON `pack_entries`
BEGIN
	SELECT RAISE(ABORT, 'pack entries are kept for good');
END;
--> statement-breakpoint
CREATE TRIGGER `pack_entries_never_change` BEFORE UPDATE ON `pack_entries`
WHEN NEW.`pack_id` IS NOT OLD.`pack_id` OR NEW.`tier` IS NOT OLD.`tier` OR NEW.`rank` IS NOT OLD.`rank`
	OR NEW.`tank_id` IS NOT OLD.`tank_id` OR NEW.`version` IS NOT OLD.`version` OR NEW.`name` IS NOT OLD.`name`
	OR NEW.`code` IS NOT OLD.`code` OR NEW.`publisher_handle` IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'a pack keeps its own copy of each tank as it was; only the publisher handle can be erased');
END;
--> statement-breakpoint
CREATE TRIGGER `moderation_log_never_deleted` BEFORE DELETE ON `moderation_log`
BEGIN
	SELECT RAISE(ABORT, 'the moderation log is never erased');
END;
--> statement-breakpoint
CREATE TRIGGER `moderation_log_only_undone` BEFORE UPDATE ON `moderation_log`
WHEN NEW.`id` IS NOT OLD.`id` OR NEW.`actor_id` IS NOT OLD.`actor_id` OR NEW.`action` IS NOT OLD.`action`
	OR NEW.`target_type` IS NOT OLD.`target_type` OR NEW.`target_id` IS NOT OLD.`target_id`
	OR NEW.`report_id` IS NOT OLD.`report_id` OR NEW.`note` IS NOT OLD.`note`
	OR NEW.`created_at` IS NOT OLD.`created_at` OR OLD.`undone_at` IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'a log entry only ever gets its one undone mark');
END;

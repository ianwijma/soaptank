-- One more kind of moderation log entry, and one more kind of target (step 9, hardening): the owner
-- changed a server setting (`setting_changed`; the target is the setting, by its name). Done as in
-- migrations 0004 and 0006: the kinds are fixed by checks that SQLite cannot change in place, so the
-- table is made again with the new checks, its rows are copied as they are (ids and times too), and
-- its indexes and triggers are put back exactly as they were. Nothing else about the table changes.
CREATE TABLE `moderation_log_new` (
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
	CONSTRAINT `moderation_log_action_known` CHECK (`action` IN ('tank_removed', 'tank_restored', 'user_banned', 'user_unbanned', 'moderator_appointed', 'moderator_removed', 'report_confirmed', 'report_dismissed', 'sessions_ended', 'period_undone', 'user_report_blocked', 'user_report_unblocked', 'ban_removed', 'account_erased', 'setting_changed')),
	CONSTRAINT `moderation_log_target_known` CHECK (`target_type` IN ('tank', 'user', 'report', 'setting')),
	CONSTRAINT `moderation_log_undo_is_whole` CHECK ((`undone_at` IS NULL) = (`undone_by` IS NULL))
);
--> statement-breakpoint
INSERT INTO `moderation_log_new` (`id`, `actor_id`, `action`, `target_type`, `target_id`, `report_id`, `note`, `created_at`, `undone_at`, `undone_by`)
SELECT `id`, `actor_id`, `action`, `target_type`, `target_id`, `report_id`, `note`, `created_at`, `undone_at`, `undone_by` FROM `moderation_log`;
--> statement-breakpoint
DROP TABLE `moderation_log`;
--> statement-breakpoint
ALTER TABLE `moderation_log_new` RENAME TO `moderation_log`;
--> statement-breakpoint
CREATE INDEX `moderation_log_actor_idx` ON `moderation_log` (`actor_id`, `created_at`);
--> statement-breakpoint
CREATE INDEX `moderation_log_target_idx` ON `moderation_log` (`target_type`, `target_id`);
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

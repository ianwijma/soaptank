-- Login and accounts (step 9, BE5; docs/backend-security.md sections 1, 2 and 9): the sessions, the
-- logins under way, and what an account has to keep so that a deleted person can return, so that a
-- ban survives an erasure, and so that a pack's credit can be put back.
--
-- The `users` table is not rebuilt. Its check `users_deleted_keeps_no_personal_data` stays true as
-- it is: a deleted account has no live Discord id and no live handle. What a soft delete keeps to
-- give back on a return sits in columns of its own, which no route returns:
--   * `kept_discord_id`: the Discord id, so the person is found again at login (decision 73);
--   * `kept_handle`: the old username, scrambled with a key from the environment, so the name is
--     released at once and can be given back if it is still free (decisions 73 and 81);
--   * `erased_at`: set when the owner wipes the account on request (decisions 74 and 82), together
--     with both columns above emptied;
--   * `ban_hash`: a keyed hash of the Discord id of a banned account, kept through an erasure so a
--     new account with that Discord id starts banned (decision 75).
-- Times are whole milliseconds since 1970 (UTC). Flags are 0 or 1.
ALTER TABLE `users` ADD `kept_discord_id` text CHECK (`kept_discord_id` IS NULL OR `deleted_at` IS NOT NULL);
--> statement-breakpoint
ALTER TABLE `users` ADD `kept_handle` text CHECK (`kept_handle` IS NULL OR `deleted_at` IS NOT NULL);
--> statement-breakpoint
ALTER TABLE `users` ADD `erased_at` integer CHECK (`erased_at` IS NULL OR (`deleted_at` IS NOT NULL AND `kept_discord_id` IS NULL AND `kept_handle` IS NULL));
--> statement-breakpoint
ALTER TABLE `users` ADD `ban_hash` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `users_kept_discord_id_unique` ON `users` (`kept_discord_id`);
--> statement-breakpoint
-- One account per Discord id, whichever column holds it: a live account and a soft-deleted one can
-- never have the same id, so a login finds exactly one account to return to.
CREATE UNIQUE INDEX `users_identity_unique` ON `users` (coalesce(`discord_id`, `kept_discord_id`));
--> statement-breakpoint
CREATE INDEX `users_ban_hash_idx` ON `users` (`ban_hash`);
--> statement-breakpoint
-- A session: the hash of the random id the cookie holds, never the id itself, so a copied database
-- or backup holds no usable session. `created_at` is the time of the login (moderator and owner
-- powers need it to be under 7 days old); `expires_at` moves on with every use. `two_step` is the
-- Discord two-step flag read at that login.
CREATE TABLE `sessions` (
	`id_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`two_step` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT `sessions_two_step_is_flag` CHECK (`two_step` IN (0, 1)),
	CONSTRAINT `sessions_expires_after_login` CHECK (`expires_at` > `created_at`)
);
--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);
--> statement-breakpoint
CREATE INDEX `sessions_expires_idx` ON `sessions` (`expires_at`);
--> statement-breakpoint
-- A login that has started and not come back yet: the hash of its random `state`, the area of the
-- game to return to, and the PKCE verifier for the code exchange. Deleted when used or expired.
CREATE TABLE `login_states` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`return_path` text NOT NULL,
	`code_verifier` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT `login_states_expires_after_start` CHECK (`expires_at` > `created_at`)
);
--> statement-breakpoint
CREATE INDEX `login_states_expires_idx` ON `login_states` (`expires_at`);
--> statement-breakpoint
-- A pack keeps its own copy of the publisher's name (plan G, "Packs"). A deletion empties it, and a
-- return (decision 81) must put it back: so the handle may now be set again, but only to the handle
-- that the account which published the tank has at that moment, never to any other text.
DROP TRIGGER `pack_entries_never_change`;
--> statement-breakpoint
CREATE TRIGGER `pack_entries_never_change` BEFORE UPDATE ON `pack_entries`
WHEN NEW.`pack_id` IS NOT OLD.`pack_id` OR NEW.`tier` IS NOT OLD.`tier` OR NEW.`rank` IS NOT OLD.`rank`
	OR NEW.`tank_id` IS NOT OLD.`tank_id` OR NEW.`version` IS NOT OLD.`version` OR NEW.`name` IS NOT OLD.`name`
	OR NEW.`code` IS NOT OLD.`code`
	OR (NEW.`publisher_handle` IS NOT OLD.`publisher_handle` AND NEW.`publisher_handle` IS NOT NULL AND NEW.`publisher_handle` IS NOT (
		SELECT `users`.`handle` FROM `tanks` JOIN `users` ON `users`.`id` = `tanks`.`owner_id` WHERE `tanks`.`id` = NEW.`tank_id`))
BEGIN
	SELECT RAISE(ABORT, 'a pack keeps its own copy of each tank as it was; only the publisher handle can be emptied, or put back as the publisher''s own');
END;

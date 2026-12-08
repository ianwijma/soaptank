-- Decision 167: no secret ban key. An account erased while a ban is in force keeps its plain Discord
-- id in `ban_discord_id`, so a person who logs in again starts banned; every other erased account
-- loses its Discord id as before. This replaces `ban_hash` (decision 75), a keyed hash that needed
-- `SOAPTANK_BAN_HASH_KEY`.
--
-- Existing rows: a hash cannot be turned back into an id, so a `ban_hash` that exists is dropped
-- with its column. There is no production data yet. Were there some, every account keeps its
-- `banned_at` and its `bans` row; only the memory of an erased account's id would be lost.
ALTER TABLE `users` ADD `ban_discord_id` text;
--> statement-breakpoint
CREATE INDEX `users_ban_discord_id_idx` ON `users` (`ban_discord_id`);
--> statement-breakpoint
DROP INDEX `users_ban_hash_idx`;
--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `ban_hash`;

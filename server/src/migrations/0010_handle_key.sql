-- Handle uniqueness whatever the case, also outside ASCII (step 9, hardening). `users.handle` is
-- unique under SQLite's NOCASE, which folds the 26 ASCII letters only, so "Éric" and "éric" could be
-- two accounts. The fold needs Unicode case mapping, which SQLite has no function for, so the program
-- computes it (`handle-key.ts`) and keeps it in `handle_key`, under its own unique index. A NULL key
-- is any number of accounts (no handle).
--
-- The rows that already have a handle get their key when the program starts, right after the
-- migrations (`backfillHandleKeys`): it stops the start, changing nothing, if two existing handles
-- are one once folded, and says which accounts.
ALTER TABLE `users` ADD `handle_key` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `users_handle_key_unique` ON `users` (`handle_key`);

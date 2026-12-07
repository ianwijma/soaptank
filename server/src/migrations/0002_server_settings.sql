-- Server settings (step 9, G2): numbers the owner can change while the server runs, such as the
-- publishes a day an account may make (decision 125) and the tanks per tier of a weekly pack
-- (decision 112). A setting that has no row here has the default the code gives it
-- (`server/src/settings.ts`), so a new database needs no seeding. Times are whole milliseconds
-- since 1970 (UTC). `updated_by` is the owner account that last changed it.
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);

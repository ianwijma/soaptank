-- The kept mark of an own library tank (step 9, decisions 208 and 210): a subscribed tank the
-- workshop removed stays with the player as their own tank (decision 199). The tank keeps the name
-- of its maker as plain text (`kept_maker`, decision 208) and the identity of the build it was kept
-- with (`kept_build`, decision 210: Publish is withheld while the build is still that one), so both
-- follow the account to other devices. Both are null for every tank that was not kept this way.
-- Added to a table that already holds data: no existing column or row changes.
ALTER TABLE `library_tanks` ADD `kept_maker` text;
--> statement-breakpoint
ALTER TABLE `library_tanks` ADD `kept_build` text CHECK (`kept_build` IS NULL OR (length(`kept_build`) = 32 AND `kept_build` NOT GLOB '*[^0-9a-f]*'));

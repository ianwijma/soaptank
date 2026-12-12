-- The remix mark of a published tank (decisions 64, 72 and 76): the direct parent of a workshop
-- tank that was made by remixing, set once at its first publish and never changed by a new version.
--   * `remix_of_tank_id` and `remix_of_version`: the workshop tank and the exact version remixed.
--     The original may be removed later; its row stays, so the name still shows (decision 73);
--   * `remix_of_builtin`: the id of the built-in tank remixed, instead of a workshop tank.
-- The check on the last column: no mark at all, or a built-in alone, or a workshop tank with its
-- version (from 1). A tank never points at both. All null for every tank that is no remix. Added to
-- a table that already holds data: no existing column or row changes, and no index.
ALTER TABLE `tanks` ADD `remix_of_tank_id` text REFERENCES `tanks`(`id`);
--> statement-breakpoint
ALTER TABLE `tanks` ADD `remix_of_version` integer;
--> statement-breakpoint
ALTER TABLE `tanks` ADD `remix_of_builtin` text CHECK ((`remix_of_tank_id` IS NULL AND `remix_of_version` IS NULL) OR (`remix_of_tank_id` IS NOT NULL AND `remix_of_version` IS NOT NULL AND `remix_of_version` >= 1 AND `remix_of_builtin` IS NULL));

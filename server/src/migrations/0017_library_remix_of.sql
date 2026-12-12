-- The remix mark of an own library tank (decision 78): a tank made by remixing a built-in tank or a
-- workshop tank records its direct parent, so "Remix of ..." follows the account to other devices
-- (decisions 71, 79 and 83). Four parts, all null for a tank that is no remix:
--   * `remix_kind`: 'builtin' or 'workshop';
--   * `remix_of`: the built-in id, or the id of the workshop tank that was remixed;
--   * `remix_version`: the exact version of the workshop tank that was remixed (a built-in has none);
--   * `remix_name`: the name of the workshop tank at remix time (names never change, decision 109;
--     a built-in's name comes from the game's catalog, so none is kept).
-- The check on the last column holds the four together: all null; or a built-in with an id only; or
-- a workshop tank with an id, a version from 1 and a name. Added to a table that already holds data:
-- no existing column or row changes, and no index (the mark is only read with its tank).
ALTER TABLE `library_tanks` ADD `remix_kind` text CHECK (`remix_kind` IS NULL OR `remix_kind` IN ('builtin', 'workshop'));
--> statement-breakpoint
ALTER TABLE `library_tanks` ADD `remix_of` text;
--> statement-breakpoint
ALTER TABLE `library_tanks` ADD `remix_version` integer;
--> statement-breakpoint
ALTER TABLE `library_tanks` ADD `remix_name` text CHECK (coalesce((`remix_kind` IS NULL AND `remix_of` IS NULL AND `remix_version` IS NULL AND `remix_name` IS NULL) OR (`remix_kind` = 'builtin' AND `remix_of` IS NOT NULL AND `remix_version` IS NULL AND `remix_name` IS NULL) OR (`remix_kind` = 'workshop' AND `remix_of` IS NOT NULL AND `remix_version` IS NOT NULL AND `remix_version` >= 1 AND `remix_name` IS NOT NULL), 0));

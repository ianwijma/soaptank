-- Recalculating the stored tier when the stat formulas change (step 9, plan workstream G "Stats":
-- "The tier it stores for filtering is a cached result, recalculated when the formulas change").
-- Each `tank_versions` row already says which formula version its tier, stats and `stats_version`
-- were calculated with, so no column is added. This index makes the one question a normal start
-- asks, "is any stored result older than the formulas?", a single look instead of a scan of the
-- table (`stats-recalculation.ts`). It changes no row, and the table's trigger is not touched.
CREATE INDEX `tank_versions_stats_version_idx` ON `tank_versions` (`stats_version`);

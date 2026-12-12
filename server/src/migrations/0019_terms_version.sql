-- The terms version a publisher saw (decision 95): the version of the publishing terms shown when a
-- tank or a new version was published, stored on the version row. Null for every row published
-- before this column existed (no backfill), and for a publish from an older cached game that sent
-- none. Never shown in public reads. Added to a table that already holds data: no existing column
-- or row changes, and no index.
ALTER TABLE `tank_versions` ADD `terms_version` text;

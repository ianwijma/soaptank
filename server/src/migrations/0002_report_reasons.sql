-- A report names one of four reasons and nothing else (decision 132: no "Other", no free text
-- anywhere in a report). The route checks it; this keeps it true whatever writes to the table.
-- The `reports` table is not rebuilt, so the rules are triggers, like the other rules of the data.
CREATE TRIGGER `reports_reason_known` BEFORE INSERT ON `reports`
WHEN NEW.`reason` NOT IN ('offensive_name_or_note', 'offensive_drawing', 'broken_or_unfair', 'spam_or_copy')
BEGIN
	SELECT RAISE(ABORT, 'a report gives one of the four reasons and nothing else');
END;
--> statement-breakpoint
-- Nothing is ever erased (plan: "Removal hides, it never erases"): a report is kept for good, and
-- what it says never changes. Only its handling (who, when, the outcome) is filled in, and may be
-- put back by the owner's undo.
CREATE TRIGGER `reports_never_deleted` BEFORE DELETE ON `reports`
BEGIN
	SELECT RAISE(ABORT, 'reports are kept for good');
END;
--> statement-breakpoint
CREATE TRIGGER `reports_only_handling_changes` BEFORE UPDATE ON `reports`
WHEN NEW.`id` IS NOT OLD.`id` OR NEW.`tank_id` IS NOT OLD.`tank_id` OR NEW.`version` IS NOT OLD.`version`
	OR NEW.`reporter_id` IS NOT OLD.`reporter_id` OR NEW.`reason` IS NOT OLD.`reason`
	OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
	SELECT RAISE(ABORT, 'a report never changes; only its handling is filled in');
END;

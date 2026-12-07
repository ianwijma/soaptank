-- A report names one of four reasons and nothing else (decision 132: no "Other", no free text
-- anywhere in a report). The route checks it; this keeps it true whatever writes to the table.
-- The `reports` table is not rebuilt, so the rule is a trigger, like the other rules of the data.
CREATE TRIGGER `reports_reason_known` BEFORE INSERT ON `reports`
WHEN NEW.`reason` NOT IN ('offensive_name_or_note', 'offensive_drawing', 'broken_or_unfair', 'spam_or_copy')
BEGIN
	SELECT RAISE(ABORT, 'a report gives one of the four reasons and nothing else');
END;

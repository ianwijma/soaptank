-- Decision 167: no secret key. The old username of a soft-deleted account (`kept_handle`) used to
-- be scrambled with `SOAPTANK_BAN_HASH_KEY`; it is now stored as the name it was (UNCONFIRMED: a
-- reversible scramble needs a key, so the name is kept plain in a column no route returns).
--
-- Existing rows: every `kept_handle` now is scrambled text that cannot be opened without the key,
-- and a return would read it as a username. They are emptied, so a returning person picks a new
-- name (as they already do when the old one was taken). There is no production data yet.
UPDATE `users` SET `kept_handle` = NULL WHERE `kept_handle` IS NOT NULL;

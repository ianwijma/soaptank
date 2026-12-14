/**
 * The profile version this game writes. Kept apart from `profile-upgrade.ts` on purpose: that
 * module pulls in the tank build code and its JSON data, which the browser tests (loaded by plain
 * Node) cannot import. The storage key keeps `.v1` whatever this is.
 */
export const PROFILE_VERSION = 13;

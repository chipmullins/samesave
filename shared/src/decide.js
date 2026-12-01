// What should the desktop app do before a game starts, and after it closes?
//
// Three fingerprints go in:
//   local = the save folder on this computer right now
//   base  = the version this computer last synced
//   head  = the newest version in the cloud
// Each is a hash string, or null if it doesn't exist.

const LAUNCH = {
  IN_SYNC: 'in_sync', // nothing to do, start the game
  DOWNLOAD: 'download', // another device played: fetch the newer save first
  UPLOAD: 'upload', // this computer has changes that never got uploaded
  ADOPT: 'adopt', // local already matches the cloud: just record it as our base
  CONFLICT: 'conflict', // both sides changed: ask the user
  NOTHING_YET: 'nothing_yet', // no save anywhere yet
};

function decideLaunch({ local, base, head }) {
  if (!head) {
    // Nothing in the cloud yet.
    return local ? LAUNCH.UPLOAD : LAUNCH.NOTHING_YET;
  }
  if (local === head) {
    // Already identical; if we never recorded a base (fresh install), adopt it.
    return base === head ? LAUNCH.IN_SYNC : LAUNCH.ADOPT;
  }
  if (!local) return LAUNCH.DOWNLOAD; // new computer, or the folder was deleted

  if (!base) {
    // This computer has a save that was never synced, and so does the cloud.
    // We can't tell which is newer, so the user decides.
    return LAUNCH.CONFLICT;
  }

  const localChanged = local !== base;
  const cloudChanged = head !== base;
  if (!localChanged && cloudChanged) return LAUNCH.DOWNLOAD;
  if (localChanged && !cloudChanged) return LAUNCH.UPLOAD;
  return LAUNCH.CONFLICT; // both changed since the last sync
}

const EXIT = { NOTHING: 'nothing', UPLOAD: 'upload' };

// After the game closes: upload only if the save actually changed.
// If another device uploaded meanwhile, the server answers 409 and the
// app shows the conflict screen.
function decideExit({ local, base }) {
  if (!local) return EXIT.NOTHING;
  return local === base ? EXIT.NOTHING : EXIT.UPLOAD;
}

module.exports = { decideLaunch, decideExit, LAUNCH, EXIT };

// Packs a whole save folder into one zip, and unpacks it again.
// Always the WHOLE folder: some games won't load a save file without the
// other files next to it.
const AdmZip = require('adm-zip');

function zipFolder(folder) {
  const zip = new AdmZip();
  zip.addLocalFolder(folder);
  return zip.toBuffer();
}

function unzipTo(buffer, targetFolder) {
  const zip = new AdmZip(buffer);
  // adm-zip refuses entries that would land outside targetFolder ("zip slip").
  zip.extractAllTo(targetFolder, true);
}

module.exports = { zipFolder, unzipTo };

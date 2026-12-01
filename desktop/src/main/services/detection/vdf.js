// Reads Valve's "VDF" (KeyValues) text format, used by Steam's library files:
//
//   "libraryfolders"
//   {
//       "0"  { "path"  "C:\\Program Files (x86)\\Steam" ... }
//   }
//
// Becomes: { libraryfolders: { 0: { path: 'C:\\Program Files (x86)\\Steam' } } }
// Keys are lowercased, because Steam isn't consistent about capitals.
function parseVdf(text) {
  const tokens = [];
  const re = /"((?:\\.|[^"\\])*)"|([{}])|\/\/[^\n]*|([^\s{}"]+)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[1] !== undefined) tokens.push({ str: m[1].replace(/\\(.)/g, '$1') });
    else if (m[2]) tokens.push({ brace: m[2] });
    else if (m[3]) tokens.push({ str: m[3] });
    // comments are skipped
  }

  let i = 0;
  function readObject() {
    const obj = {};
    while (i < tokens.length) {
      const t = tokens[i++];
      if (t.brace === '}') return obj;
      if (t.str === undefined) continue;
      const key = t.str.toLowerCase();
      const next = tokens[i++];
      if (!next) break;
      obj[key] = next.brace === '{' ? readObject() : next.str;
    }
    return obj;
  }
  return readObject();
}

module.exports = { parseVdf };

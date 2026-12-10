'use strict';
/**
 * Removes the Authenticode signature from a Windows .exe (as `signtool remove /s` does), so the
 * copy of node.exe that becomes RapidMed.exe carries no signature that the added app would break.
 * Usage: node strip-signature.cjs RapidMed.exe
 */
const fs = require('node:fs');

const file = process.argv[2];
if (!file) {
  console.error('usage: node strip-signature.cjs <file.exe>');
  process.exit(2);
}
let exe = fs.readFileSync(file);
if (exe.readUInt16LE(0) !== 0x5a4d) throw new Error(`${file} is not a Windows program (no MZ header)`);
const pe = exe.readUInt32LE(0x3c);
if (exe.readUInt32LE(pe) !== 0x00004550) throw new Error(`${file} has no PE header`);
const optional = pe + 24;
const magic = exe.readUInt16LE(optional);
if (magic !== 0x20b && magic !== 0x10b) throw new Error(`${file}: unknown optional header ${magic.toString(16)}`);
const directories = optional + (magic === 0x20b ? 112 : 96);
const security = directories + 4 * 8; // IMAGE_DIRECTORY_ENTRY_SECURITY
const start = exe.readUInt32LE(security);
const size = exe.readUInt32LE(security + 4);
if (size === 0) {
  console.log(`${file}: not signed`);
  process.exit(0);
}
// The signature sits at the end of the file, outside every section.
if (start + size < exe.length - 8) throw new Error(`${file}: the signature is not at the end of the file`);
exe = exe.subarray(0, start);
exe.writeUInt32LE(0, security);
exe.writeUInt32LE(0, security + 4);
exe.writeUInt32LE(0, optional + 64); // the checksum covered the signature; 0 means "not set"
fs.writeFileSync(file, exe);
console.log(`${file}: signature removed (${size} bytes)`);

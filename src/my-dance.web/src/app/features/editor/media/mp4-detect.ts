const FIRST_BOXES = ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'styp', 'moof'];

/** True for MP4 and MOV, including kinds the demuxer then rejects with a clear message. Needs 8 bytes. */
export function looksLikeMp4(firstBytes: Uint8Array): boolean {
  if (firstBytes.length < 8) return false;
  // Old QuickTime files have no ftyp box, so any usual first box counts.
  return FIRST_BOXES.includes(String.fromCharCode(...firstBytes.subarray(4, 8)));
}

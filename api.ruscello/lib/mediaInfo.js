// What a video file is, read from its first few megabytes: container, codec, picture size,
// bit depth and HDR format. The player uses it to label the stream (e.g. "4K · HDR10") and to
// say when HDR will show as SDR on the device.
//
// Two sources, because files don't always declare their colour in the container:
// 1. The container's own description: Matroska's video track (CodecID, PixelWidth/Height,
//    Colour) or MP4's sample entry (hvc1/avc1/dvh1…, colr, mdcv, dvcC).
// 2. The first frames' HEVC messages: mastering-display SEI (HDR10), HDR10+ SEI, the
//    alternative-transfer SEI set to HLG, and Dolby Vision RPU units. Found by their byte
//    signatures, so a file whose container is silent is still recognised.
//
// Result: { container, codec, width, height, bitDepth, hdr } with null for anything unknown.
// `hdr` is "Dolby Vision", "HDR10+", "HDR10", "HLG" or null (SDR or not found).

const TRANSFER_PQ = 16;
const TRANSFER_HLG = 18;

// Byte signatures of HEVC NAL units in the stream (2-byte NAL header, then the SEI payload
// type and size).
const SIGNATURES = {
  // Prefix SEI (type 39 -> 0x4E 0x01), payload 137 mastering display colour volume (24 bytes).
  masteringDisplay: Buffer.from([0x4e, 0x01, 0x89, 0x18]),
  // Prefix SEI, payload 4 user_data_registered: ITU-T T.35 USA (0xB5), Samsung (0x003C),
  // application "HDR10+" (0x0001).
  hdr10Plus: Buffer.from([0xb5, 0x00, 0x3c, 0x00, 0x01]),
  // Prefix SEI, payload 147 alternative transfer characteristics = 18 (HLG).
  hlg: Buffer.from([0x4e, 0x01, 0x93, 0x01, TRANSFER_HLG]),
  // NAL type 62 (0x7C 0x01): Dolby Vision RPU.
  dolbyVisionRpu: Buffer.from([0x7c, 0x01, 0x19]),
};

const MKV_CODECS = { "V_MPEGH/ISO/HEVC": "hevc", "V_MPEG4/ISO/AVC": "h264", V_AV1: "av1", V_VP9: "vp9", V_VP8: "vp8" };
const MP4_CODECS = { hvc1: "hevc", hev1: "hevc", dvh1: "hevc", dvhe: "hevc", avc1: "h264", avc3: "h264", av01: "av1", vp09: "vp9" };

// --- Matroska (EBML) -------------------------------------------------------------------------

// An EBML variable-length number at `pos`: { value, length }. Element ids keep their marker bit.
function readVint(buf, pos, keepMarker) {
  const first = buf[pos];
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + buf[pos + i];
  return { value, length };
}

// The child elements in [start, end): [{ id, start, end }] (cut at the end of the buffer).
function ebmlChildren(buf, start, end) {
  const list = [];
  let pos = start;
  while (pos < end && pos < buf.length - 1) {
    const id = readVint(buf, pos, true);
    pos += id.length;
    const size = readVint(buf, pos, false);
    pos += size.length;
    const unknownSize = size.value === 2 ** (7 * size.length) - 1;
    const bodyEnd = unknownSize ? end : pos + size.value;
    list.push({ id: id.value, start: pos, end: Math.min(bodyEnd, buf.length) });
    if (unknownSize) break;
    pos = bodyEnd;
  }
  return list;
}

const child = (buf, parent, id) => ebmlChildren(buf, parent.start, parent.end).find((c) => c.id === id);
const uint = (buf, el) => (el ? buf.subarray(el.start, el.end).reduce((n, b) => n * 256 + b, 0) : null);

function readMatroska(buf) {
  const info = {};
  const segment = ebmlChildren(buf, 0, buf.length).find((c) => c.id === 0x18538067);
  const tracks = segment && child(buf, segment, 0x1654ae6b);
  if (!tracks) return info;
  for (const entry of ebmlChildren(buf, tracks.start, tracks.end).filter((c) => c.id === 0xae)) {
    const video = child(buf, entry, 0xe0);
    if (!video) continue;
    const codecId = child(buf, entry, 0x86);
    info.codec = codecId ? (MKV_CODECS[buf.subarray(codecId.start, codecId.end).toString("latin1")] ?? null) : null;
    info.width = uint(buf, child(buf, video, 0xb0));
    info.height = uint(buf, child(buf, video, 0xba));
    const colour = child(buf, video, 0x55b0);
    if (colour) {
      info.transfer = uint(buf, child(buf, colour, 0x55ba));
      info.bitDepth = uint(buf, child(buf, colour, 0x55b2));
      info.hasMasteringMetadata = Boolean(child(buf, colour, 0x55d0));
    }
    // BlockAdditionMapping (0x41E4) carries Dolby Vision's configuration record.
    info.dolbyVision = ebmlChildren(buf, entry.start, entry.end).some((c) => c.id === 0x41e4);
    const codecPrivate = child(buf, entry, 0x63a2);
    if (info.codec === "hevc" && codecPrivate) info.bitDepth ??= hevcConfigBitDepth(buf.subarray(codecPrivate.start, codecPrivate.end));
    break;
  }
  return info;
}

// --- MP4 (ISO BMFF) --------------------------------------------------------------------------

function mp4Boxes(buf, start, end) {
  const list = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    let header = 8;
    if (size === 1 && pos + 16 <= end) {
      size = Number(buf.readBigUInt64BE(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header) break;
    list.push({ type, start: pos + header, end: Math.min(pos + size, buf.length) });
    pos += size;
  }
  return list;
}

// The boxes at the end of a path (e.g. moov > trak > … > stsd), every match at each level.
function mp4Find(buf, boxes, path) {
  const matches = boxes.filter((b) => b.type === path[0]);
  if (path.length === 1) return matches;
  return matches.flatMap((b) => mp4Find(buf, mp4Boxes(buf, b.start, b.end), path.slice(1)));
}

function readMp4(buf) {
  const info = {};
  const top = mp4Boxes(buf, 0, buf.length);
  for (const stsd of mp4Find(buf, top, ["moov", "trak", "mdia", "minf", "stbl", "stsd"])) {
    // stsd: version/flags (4) and entry count (4), then sample entries.
    const entry = mp4Boxes(buf, stsd.start + 8, stsd.end)[0];
    if (!entry || !MP4_CODECS[entry.type]) continue;
    info.codec = MP4_CODECS[entry.type];
    // Visual sample entry: 6 reserved + 2 index + 16 predefined, then width and height.
    info.width = buf.readUInt16BE(entry.start + 24);
    info.height = buf.readUInt16BE(entry.start + 26);
    // Its child boxes start after the 78-byte visual sample entry header.
    const children = mp4Boxes(buf, entry.start + 78, entry.end);
    const colr = children.find((b) => b.type === "colr");
    if (colr && buf.toString("latin1", colr.start, colr.start + 4) === "nclx") info.transfer = buf.readUInt16BE(colr.start + 6);
    info.hasMasteringMetadata = children.some((b) => b.type === "mdcv");
    info.dolbyVision = ["dvh1", "dvhe"].includes(entry.type) || children.some((b) => b.type === "dvcC" || b.type === "dvvC");
    const hvcC = children.find((b) => b.type === "hvcC");
    if (hvcC) info.bitDepth = hevcConfigBitDepth(buf.subarray(hvcC.start, hvcC.end));
    break;
  }
  return info;
}

// HEVCDecoderConfigurationRecord: byte 17 holds bitDepthLumaMinus8 (low 3 bits).
function hevcConfigBitDepth(record) {
  return record.length > 17 ? (record[17] & 0x07) + 8 : null;
}

// --- Both ------------------------------------------------------------------------------------

function containerOf(buf) {
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) {
    // The EBML header's DocType says which: "matroska" or "webm".
    return buf.subarray(0, 64).includes("webm") ? "webm" : "mkv";
  }
  if (buf.length >= 8 && buf.toString("latin1", 4, 8) === "ftyp") return "mp4";
  return null;
}

function hdrFormat(described, buf) {
  if (described.dolbyVision || buf.includes(SIGNATURES.dolbyVisionRpu)) return "Dolby Vision";
  if (buf.includes(SIGNATURES.hdr10Plus)) return "HDR10+";
  if (described.transfer === TRANSFER_HLG || buf.includes(SIGNATURES.hlg)) return "HLG";
  if (described.transfer === TRANSFER_PQ || described.hasMasteringMetadata || buf.includes(SIGNATURES.masteringDisplay)) return "HDR10";
  return null;
}

function readMediaInfo(buf) {
  const container = containerOf(buf);
  let described = {};
  try {
    if (container === "mkv" || container === "webm") described = readMatroska(buf);
    else if (container === "mp4") described = readMp4(buf);
  } catch {
    // A truncated or unusual header: fall back to the frame signatures alone.
  }
  return {
    container,
    codec: described.codec ?? null,
    width: described.width ?? null,
    height: described.height ?? null,
    bitDepth: described.bitDepth ?? null,
    hdr: hdrFormat(described, buf),
  };
}

module.exports = { readMediaInfo };

import sharp from "sharp";

export async function prepareProfilePhoto(input: Buffer) {
  const image = sharp(input, { failOn: "warning", limitInputPixels: 4_000_000 });
  const metadata = await image.metadata();
  if (metadata.format !== "webp" || (metadata.pages ?? 1) !== 1) {
    throw new Error("Expected a still WebP image.");
  }

  const [full, blur2, blur1] = await Promise.all([
    image.clone().resize(800, 800, { fit: "inside", withoutEnlargement: true }).webp().toBuffer(),
    image.clone().resize(160, 160, { fit: "inside", withoutEnlargement: true }).blur(10).webp().toBuffer(),
    image.clone().resize(64, 64, { fit: "inside", withoutEnlargement: true }).blur(18).webp().toBuffer(),
  ]);
  return { full, blur2, blur1 };
}

export function voiceMediaFormat(input: Buffer) {
  if (input.length < 16) return null;
  if (input.readUInt32BE(0) === 0x1a45dfa3 &&
      input.subarray(0, 64).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]))) {
    return { extension: "webm", contentType: "audio/webm" };
  }
  if (input.toString("ascii", 0, 4) === "OggS" && input[4] === 0 &&
      input.subarray(0, 96).includes(Buffer.from("OpusHead"))) {
    return { extension: "ogg", contentType: "audio/ogg" };
  }
  const boxSize = input.readUInt32BE(0);
  if (boxSize >= 16 && boxSize <= input.length &&
      input.toString("ascii", 4, 8) === "ftyp" &&
      ["M4A ", "isom", "mp42", "mp41"].includes(input.toString("ascii", 8, 12))) {
    return { extension: "mp4", contentType: "audio/mp4" };
  }
  return null;
}

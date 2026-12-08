// Rebuild the image from rendered pixels. Unknown metadata blocks, embedded
// thumbnails and original filenames never enter the resulting file.
export async function stripPhotoMetadata(file: Blob): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) {
      throw new Error("This browser could not prepare the photo.");
    }
    context.drawImage(image, 0, 0);
    const mime = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not remove photo metadata.")), mime, 0.95)
    );
    return new File([blob], mime === "image/jpeg" ? "photo.jpg" : "photo.png", { type: blob.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

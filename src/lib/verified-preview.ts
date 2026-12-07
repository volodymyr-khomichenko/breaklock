type PreviewMetadata = {
  version: string;
  commit: string;
  updatedAt: string;
  archive: string;
  sha256: string;
};

export const verifiedPreview: PreviewMetadata | undefined =
  import.meta.env.MODE === "verified-preview" && import.meta.env.VITE_BREAKLOCK_VERIFIED_PREVIEW
    ? JSON.parse(import.meta.env.VITE_BREAKLOCK_VERIFIED_PREVIEW)
    : undefined;

export const verifiedPreviewDownload = verifiedPreview && `/__breaklock_preview/${verifiedPreview.archive}`;

import { verifiedPreview, verifiedPreviewDownload } from "@/lib/verified-preview";

export function VerifiedPreviewBanner() {
  if (!verifiedPreview) return null;
  const { version, commit, updatedAt, sha256 } = verifiedPreview;
  return (
    <aside
      aria-label="Preview test build"
      className="border-b border-line bg-mist px-5 py-3 text-sm text-ink"
      data-preview-commit={commit}
      data-preview-version={version}
      data-preview-sha256={sha256}
    >
      <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-pine">Preview / Test Build {version}</p>
          <p className="text-muted">Verified build date <time dateTime={updatedAt}>{updatedAt.slice(0, 10)} UTC</time></p>
          <p className="break-all font-mono text-xs">Commit {commit}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="rounded bg-pine px-3 py-2 font-semibold text-white" href={verifiedPreviewDownload} download>
            Download Test Build
          </a>
          <a className="rounded border border-line px-3 py-2 font-semibold" href="/?app=1">Open Web App</a>
        </div>
        <p className="w-full text-muted">
          Unzip the test build, enable Developer mode at <code>chrome://extensions</code>, and use
          Load unpacked on the extracted Breaklock folder.
        </p>
      </div>
    </aside>
  );
}

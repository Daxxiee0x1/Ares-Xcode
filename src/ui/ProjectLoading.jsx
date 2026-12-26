import { FolderOpen, LoaderCircle } from "lucide-react";

const lines = [34, 48, 0, 22, 52, 30, 17, 0, 42, 29, 60, 39, 20, 0, 36, 51, 22, 42, 14];

export function EditorSkeleton({ label }) {
  return (
    <div className="editor-skeleton" role="status">
      <div className="skeleton-lines" aria-hidden="true">
        {lines.map((width, i) => (
          <div key={i}>
            <span>{i + 1}</span>
            {width > 0 && <i style={{ width: `${width}%` }} />}
          </div>
        ))}
      </div>
      <div className="skeleton-status">
        <LoaderCircle aria-hidden="true" />
        {label}
      </div>
    </div>
  );
}

export default function ProjectLoading({ project, t }) {
  return (
    <div className="project-loading">
      <div className="skeleton-header">
        <FolderOpen aria-hidden="true" />
        <strong className="truncate">{project.name}</strong>
      </div>
      <div className="skeleton-workspace">
        <div className="skeleton-tree" aria-hidden="true">
          {[55, 35, 65, 48, 41, 60, 57].map((width) => (
            <i key={width} style={{ width: `${width}%` }} />
          ))}
        </div>
        <EditorSkeleton
          label={
            project.owner
              ? t("Menyinkronkan proyek…", "Syncing project…")
              : t("Membuka proyek…", "Opening project…")
          }
        />
      </div>
    </div>
  );
}

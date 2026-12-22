import { FolderMinus } from "lucide-react";
import type { LocalProject } from "../projects";

export function RemoveProject({
  project,
  disabled,
  remove,
}: {
  project: LocalProject;
  disabled: boolean;
  remove: (id: string) => void;
}) {
  if (!project.folder && !project.handle) return null;
  const label = "Remove " + project.name + " from list";
  return (
    <button
      className="icon closeProject"
      disabled={disabled}
      title={label}
      aria-label={label}
      onClick={() => remove(project.id)}
    >
      <FolderMinus />
    </button>
  );
}

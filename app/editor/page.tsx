import { redirect } from "next/navigation";

import { EditorShell } from "@/components/editor/editor-shell";
import { getClerkAuthPaths } from "@/lib/clerk-auth-paths";
import { fetchEditorProjectsData } from "@/lib/editor-projects-data";
import { getCurrentUserIdentity } from "@/lib/project-access";

export default async function EditorPage() {
  const identity = await getCurrentUserIdentity();
  if (!identity) {
    redirect(getClerkAuthPaths().signInPath);
  }

  const { myProjects, sharedProjects } = await fetchEditorProjectsData(identity);

  return (
    <EditorShell
      initialMyProjects={myProjects}
      initialSharedProjects={sharedProjects}
      workspaceId={null}
    />
  );
}

export function listProjectArtifactPaths(
  project: { id: string; canvasJsonPath: string | null },
  specs: { path: string }[],
  specOperations: { id: string }[],
) {
  const paths = [
    project.canvasJsonPath,
    `canvas/${project.id}.json`,
    ...specs.map(row => row.path),
    ...specOperations.map(row => `specs/${project.id}/${row.id}.md`),
  ];
  return [...new Set(paths.filter((path): path is string => Boolean(path)))];
}
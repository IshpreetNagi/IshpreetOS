import "server-only";

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseProjectMarkdown } from "@/server/content/project.parser";
import { projectCollectionSchema } from "@/server/content/project.schema";
import type { ProjectContent } from "@/server/content/project.schema";

export async function loadProjectsContent(): Promise<ProjectContent[]> {
  const directory = join(process.cwd(), "content", "projects");

  try {
    const entries = await readdir(directory, { withFileTypes: true });

    const projectFiles = entries.filter(
      (entry) => entry.isFile() && entry.name.endsWith(".md"),
    );

    const projects: ProjectContent[] = [];

    for (const file of projectFiles) {
      const filename = join(directory, file.name);

      try {
        const source = await readFile(filename, "utf8");
        const slug = file.name.slice(0, -3);
        projects.push(parseProjectMarkdown(source, slug));
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown content error";

        throw new Error(
          `Failed to load content/projects/${file.name}: ${message}`,
        );
      }
    }

    const validatedProjects = projectCollectionSchema.parse(projects);

    return validatedProjects.sort((a, b) => a.order - b.order);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown content error";

    throw new Error(`Failed to load content/projects: ${message}`);
  }
}

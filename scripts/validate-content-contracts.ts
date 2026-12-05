import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSiteYaml } from "@/server/content/site.parser";
import { parseProfileMarkdown } from "@/server/content/profile.parser";
import { parseProjectMarkdown } from "@/server/content/project.parser";
import { projectCollectionSchema } from "@/server/content/project.schema";
import type { ProjectContent } from "@/server/content/project.schema";

async function validateContentFile<T>(
  filename: string,
  label: string,
  parse: (source: string) => T,
): Promise<T> {
  try {
    const source = await readFile(
      join(process.cwd(), "content", filename),
      "utf8",
    );

    const content = parse(source);

    console.log(`${label} content schema valid: content/${filename}`);
    return content;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown content error";

    throw new Error(
      `${label} content validation failed for content/${filename}: ${message}`,
    );
  }
}

async function validateProjectCollection() {
  const directory = join(process.cwd(), "content", "projects");

  try {
    const entries = await readdir(directory, { withFileTypes: true });

    const projectFiles = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .sort((a, b) => a.name.localeCompare(b.name));

    const projects: ProjectContent[] = [];

    for (const file of projectFiles) {
      const slug = file.name.slice(0, -3);

      const project = await validateContentFile(
        `projects/${file.name}`,
        "Project",
        (source) => parseProjectMarkdown(source, slug),
      );

      projects.push(project);
    }

    projectCollectionSchema.parse(projects);

    console.log("Project collection schema valid: content/projects");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown content error";

    throw new Error(
      `Project collection validation failed for content/projects: ${message}`,
    );
  }
}

async function main() {
  await validateContentFile("site.yaml", "Site", parseSiteYaml);
  await validateContentFile("profile.md", "Profile", parseProfileMarkdown);
  await validateProjectCollection();
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "Unknown content error";

  console.error(message);
  process.exitCode = 1;
});

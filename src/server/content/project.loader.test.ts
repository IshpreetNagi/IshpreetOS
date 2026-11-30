// @vitest-environment node
import { readdir, readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadProjectsContent } from "@/server/content/project.loader";
import { join } from "node:path";
import { stringify } from "yaml";
import {
  projectContentFixture,
  projectFrontmatterFixture,
  projectMarkdownFixture,
} from "@/test/fixtures/project";

const { readdirMock } = vi.hoisted(() => ({
  readdirMock: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("node:fs/promises", () => ({
  readdir: readdirMock,
  readFile: vi.fn(),
}));

function projectSource(frontmatter: unknown, body = "") {
  return "---\n" + stringify(frontmatter) + "---\n" + body;
}

// Match content to its requested path, independently of file-reading order.
function mockFileContents(sources: ReadonlyMap<string, string>) {
  vi.mocked(readFile).mockImplementation(async (filename) => {
    const source = sources.get(String(filename));

    if (source === undefined) {
      throw new Error(`Unexpected file path in test: ${String(filename)}`);
    }

    return source;
  });
}

describe("project collection loader", () => {
  beforeEach(() => {
    vi.mocked(readdir).mockReset();
    vi.mocked(readFile).mockReset();
  });

  it("returns an empty array when the projects folder", async () => {
    vi.mocked(readdir).mockResolvedValue([]);

    await expect(loadProjectsContent()).resolves.toEqual([]);
    expect(readFile).not.toHaveBeenCalled();
  });

  it("reads a project as UTF-8 and returns validated data", async () => {
    readdirMock.mockResolvedValue([
      { name: "example-project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockResolvedValue(projectMarkdownFixture);

    await expect(loadProjectsContent()).resolves.toEqual([
      projectContentFixture,
    ]);

    expect(readFile).toHaveBeenCalledExactlyOnceWith(
      join(process.cwd(), "content", "projects", "example-project.md"),
      "utf8",
    );
  });

  it("returns projects sorted by display order rather than filename order", async () => {
    const directory = join(process.cwd(), "content", "projects");

    readdirMock.mockResolvedValue([
      { name: "a-project.md", isFile: () => true },
      { name: "z-project.md", isFile: () => true },
    ]);
    mockFileContents(new Map([
      [join(directory, "a-project.md"), projectSource({
        ...projectFrontmatterFixture,
        order: 1,
      })],
      [join(directory, "z-project.md"), projectMarkdownFixture],
    ]));

    const projects = await loadProjectsContent();

    expect(projects.map((project) => ({ slug: project.slug, order: project.order }))).toEqual([
      { slug: "z-project", order: 0 },
      { slug: "a-project", order: 1 },
    ]);
    expect(readdir).toHaveBeenCalledExactlyOnceWith(directory, {
      withFileTypes: true,
    });
    expect(readFile).toHaveBeenCalledTimes(2);
  });

  it("reads only regular Markdown files and ignores other entries", async () => {
    const directory = join(process.cwd(), "content", "projects");

    readdirMock.mockResolvedValue([
      { name: "notes.txt", isFile: () => true },
      { name: "project.mdx", isFile: () => true },
      { name: "archive.md", isFile: () => false },
      { name: "linked-project.md", isFile: () => false },
      { name: "example-project.md", isFile: () => true },
    ]);
    mockFileContents(new Map([
      [join(directory, "example-project.md"), projectMarkdownFixture],
    ]));

    await expect(loadProjectsContent()).resolves.toEqual([projectContentFixture]);
    expect(readFile).toHaveBeenCalledExactlyOnceWith(
      join(directory, "example-project.md"),
      "utf8",
    );
  });

  it("identifies the projects directory when listing it fails", async () => {
    readdirMock.mockRejectedValue(new Error("ENOENT: directory not found"));

    await expect(loadProjectsContent()).rejects.toThrow(
      "Failed to load content/projects: ENOENT: directory not found",
    );
    expect(readFile).not.toHaveBeenCalled();
  });

  it("handles a directory-listing rejection that is not an Error object", async () => {
    readdirMock.mockRejectedValue("unexpected rejection");

    await expect(loadProjectsContent()).rejects.toThrow(
      "Failed to load content/projects: Unknown content error",
    );
    expect(readFile).not.toHaveBeenCalled();
  });

  it("rejects the collection when a later file cannot be read, instead of returning partial data", async () => {
    const directory = join(process.cwd(), "content", "projects");

    readdirMock.mockResolvedValue([
      { name: "valid-project.md", isFile: () => true },
      { name: "broken-project.md", isFile: () => true },
      { name: "unread-project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockImplementation(async (filename) => {
      if (filename === join(directory, "valid-project.md")) {
        return projectMarkdownFixture;
      }

      throw new Error("EACCES: permission denied");
    });

    const loading = loadProjectsContent();

    await expect(loading).rejects.toThrow(
      "Failed to load content/projects/broken-project.md:",
    );
    await expect(loading).rejects.toThrow("EACCES: permission denied");
    expect(readFile).toHaveBeenCalledTimes(2);
    expect(readFile).not.toHaveBeenCalledWith(
      join(directory, "unread-project.md"),
      "utf8",
    );
  });

  it("identifies the project file when its read rejects without an Error object", async () => {
    readdirMock.mockResolvedValue([
      { name: "broken-project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockRejectedValue("unexpected rejection");

    await expect(loadProjectsContent()).rejects.toThrow(
      "Failed to load content/projects/broken-project.md: Unknown content error",
    );
  });

  it.each([
    {
      problem: "missing frontmatter",
      source: "Project notes without frontmatter.\n",
      reason: /Markdown must start with plain --- YAML frontmatter/,
    },
    {
      problem: "malformed YAML",
      source: "---\nname: [unterminated\n---\nProject notes.\n",
      reason: /flow sequence/i,
    },
    {
      problem: "duplicate YAML keys",
      source: "---\nname: One\nname: Two\n---\nProject notes.\n",
      reason: /unique/i,
    },
  ])("preserves the file name and parser error for $problem", async ({ source, reason }) => {
    readdirMock.mockResolvedValue([
      { name: "broken-project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockResolvedValue(source);

    const loading = loadProjectsContent();

    await expect(loading).rejects.toThrow(
      "Failed to load content/projects/broken-project.md:",
    );
    await expect(loading).rejects.toThrow(reason);
  });

  it("identifies the project file and missing required field", async () => {
    const frontmatter: Record<string, unknown> = { ...projectFrontmatterFixture };
    delete frontmatter.name;

    readdirMock.mockResolvedValue([
      { name: "broken-project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockResolvedValue(projectSource(frontmatter));

    const loading = loadProjectsContent();

    await expect(loading).rejects.toThrow(
      "Failed to load content/projects/broken-project.md:",
    );
    await expect(loading).rejects.toThrow("name");
  });

  it("rejects a filename that cannot become a valid project slug", async () => {
    readdirMock.mockResolvedValue([
      { name: "Invalid_Project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockResolvedValue(projectMarkdownFixture);

    const loading = loadProjectsContent();

    await expect(loading).rejects.toThrow(
      "Failed to load content/projects/Invalid_Project.md:",
    );
    await expect(loading).rejects.toThrow(/filename identifier/);
  });

  it("rejects frontmatter that attempts to override the filename-derived slug", async () => {
    readdirMock.mockResolvedValue([
      { name: "example-project.md", isFile: () => true },
    ]);
    vi.mocked(readFile).mockResolvedValue(projectSource({
      ...projectFrontmatterFixture,
      slug: "override-project",
    }));

    const loading = loadProjectsContent();

    await expect(loading).rejects.toThrow(
      "Failed to load content/projects/example-project.md:",
    );
    await expect(loading).rejects.toThrow("slug");
  });

  it("rejects duplicate display orders and identifies the collection error", async () => {
    readdirMock.mockResolvedValue([
      { name: "first-project.md", isFile: () => true },
      { name: "second-project.md", isFile: () => true },
    ]);
    // Both files are individually valid, but both declare order: 0.
    vi.mocked(readFile).mockResolvedValue(projectMarkdownFixture);

    const loading = loadProjectsContent();

    await expect(loading).rejects.toThrow("Failed to load content/projects:");
    await expect(loading).rejects.toThrow("Project orders must be unique");
    expect(readFile).toHaveBeenCalledTimes(2);
  });
});

// @vitest-environment node
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, rmdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { siteContentFixture, siteYamlFixture } from "@/test/fixtures/site";
import {
  profileFrontmatterFixture,
  profileMarkdownFixture,
} from "@/test/fixtures/profile";
import {
  projectFrontmatterFixture,
  projectMarkdownFixture,
} from "@/test/fixtures/project";

const execFileAsync = promisify(execFile);
const projectRoot = process.cwd();
const require = createRequire(import.meta.url);
const tsxCommand = require.resolve("tsx/cli");
const validator = join(projectRoot, "scripts", "validate-content-contracts.ts");
const tsconfig = join(projectRoot, "tsconfig.json");

function projectSource(frontmatter: unknown, body = "") {
  return "---\n" + stringify(frontmatter) + "---\n" + body;
}

describe("content-contract validation command", () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "ishpreetos-contracts-"));
    await mkdir(join(directory, "content"));

    await writeFile(
      join(directory, "content", "profile.md"),
      profileMarkdownFixture,
    );

    await mkdir(join(directory, "content", "projects"));

    await writeFile(
      join(directory, "content", "projects", "example-project.md"),
      projectMarkdownFixture,
    );
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  function runValidator() {
    // Use the real runner and parser, but read content from an isolated directory.
    return execFileAsync(
      process.execPath,
      [tsxCommand, "--tsconfig", tsconfig, validator],
      { cwd: directory, timeout: 10_000 },
    );
  }

  it("exits successfully when site, profile, and project content satisfy their schemas", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);

    const result = await runValidator();

    expect(result.stdout).toContain(
      "Site content schema valid: content/site.yaml",
    );
    expect(result.stdout).toContain(
      "Profile content schema valid: content/profile.md",
    );
    expect(result.stdout).toContain(
      "Project content schema valid: content/projects/example-project.md",
    );
    expect(result.stdout).toContain(
      "Project collection schema valid: content/projects",
    );
    expect(result.stderr).toBe("");
  }, 15_000);

  it("exits with code 1 and identifies a missing site file", async () => {
    await expect(runValidator()).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("content/site.yaml"),
    });
  }, 15_000);

  it("exits with code 1 for malformed YAML", async () => {
    await writeFile(
      join(directory, "content", "site.yaml"),
      "title: [unterminated",
    );

    await expect(runValidator()).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining(
        "Site content validation failed for content/site.yaml:",
      ),
    });
  }, 15_000);

  it("exits with code 1 for duplicate YAML keys", async () => {
    await writeFile(
      join(directory, "content", "site.yaml"),
      siteYamlFixture + "title: Duplicate title\n",
    );

    await expect(runValidator()).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/content\/site\.yaml[\s\S]*unique/i),
    });
  }, 15_000);

  it("exits with code 1 and identifies a missing required field", async () => {
    const content: Record<string, unknown> = { ...siteContentFixture };
    delete content.email;
    await writeFile(
      join(directory, "content", "site.yaml"),
      stringify(content),
    );

    await expect(runValidator()).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringMatching(/content\/site\.yaml[\s\S]*email/),
    });
  }, 15_000);

  it.each([
    {
      name: "an invalid email",
      content: { ...siteContentFixture, email: "not-an-email" },
      field: "email",
    },
    {
      name: "a disallowed URL protocol",
      content: { ...siteContentFixture, resumeUrl: "javascript:alert(1)" },
      field: "resumeUrl",
    },
    {
      name: "an unexpected field",
      content: { ...siteContentFixture, decription: "Misspelled field" },
      field: "decription",
    },
  ])(
    "exits with code 1 for $name",
    async ({ content, field }) => {
      await writeFile(
        join(directory, "content", "site.yaml"),
        stringify(content),
      );

      await expect(runValidator()).rejects.toMatchObject({
        code: 1,
        stderr: expect.stringContaining(field),
      });
    },
    15_000,
  );

  it("exits with code 1 and identifies a missing profile file", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    await rm(join(directory, "content", "profile.md"));

    await expect(runValidator()).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining(
        "Site content schema valid: content/site.yaml",
      ),
      stderr: expect.stringContaining(
        "Profile content validation failed for content/profile.md:",
      ),
    });
  }, 15_000);

  it.each([
    {
      name: "malformed profile YAML",
      source: "---\nheading: [unterminated\n---\nA profile body.\n",
      detailPattern: /flow sequence/i,
    },
    {
      name: "missing profile frontmatter",
      source: "A biography without frontmatter.\n",
      detailPattern: /Markdown must start with plain --- YAML frontmatter/,
    },
    {
      name: "duplicate profile frontmatter keys",
      source:
        "---\n" +
        stringify(profileFrontmatterFixture) +
        "heading: Duplicate heading\n---\nA profile body.\n",
      detailPattern: /unique/i,
    },
    {
      name: "a missing profile introduction",
      source: "---\nheading: About\n---\nA profile body.\n",
      detailPattern: /introduction/,
    },
    {
      name: "a blank profile body",
      source: "---\n" + stringify(profileFrontmatterFixture) + "---\n \n\t",
      detailPattern: /Markdown body must not be blank/,
    },
    {
      name: "an unexpected profile field",
      source:
        "---\n" +
        stringify({ ...profileFrontmatterFixture, extra: "Unexpected field" }) +
        "---\nA profile body.\n",
      detailPattern: /extra/,
    },
  ])(
    "exits with code 1 and identifies $name",
    async ({ source, detailPattern }) => {
      // Valid site content ensures the command reaches profile validation.
      await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
      await writeFile(join(directory, "content", "profile.md"), source);

      const validation = runValidator();

      await expect(validation).rejects.toMatchObject({
        code: 1,
        stdout: expect.stringContaining(
          "Site content schema valid: content/site.yaml",
        ),
        stderr: expect.stringContaining(
          "Profile content validation failed for content/profile.md:",
        ),
      });
      await expect(validation).rejects.toMatchObject({
        stderr: expect.stringMatching(detailPattern),
      });
    },
    15_000,
  );

  it("discovers an additional project and accepts completed and in-progress entries together", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    const frontmatter: Record<string, unknown> = {
      ...projectFrontmatterFixture,
      name: "New project",
      status: "in-progress",
      order: 1,
    };
    delete frontmatter.completionDate;
    await writeFile(
      join(directory, "content", "projects", "new-project.md"),
      projectSource(frontmatter, "New project notes.\n"),
    );

    const result = await runValidator();

    expect(result.stdout).toContain(
      "Project content schema valid: content/projects/example-project.md",
    );
    expect(result.stdout).toContain(
      "Project content schema valid: content/projects/new-project.md",
    );
    expect(result.stdout).toContain(
      "Project collection schema valid: content/projects",
    );
    expect(result.stderr).toBe("");
  }, 15_000);

  it("accepts an existing empty projects directory", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    await rm(join(directory, "content", "projects", "example-project.md"));

    const result = await runValidator();

    expect(result.stdout).toContain(
      "Project collection schema valid: content/projects",
    );
    expect(result.stdout).not.toContain("Project content schema valid:");
    expect(result.stderr).toBe("");
  }, 15_000);

  it("exits with code 1 and identifies a missing projects directory", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    // Remove only the fixture file, then its empty directory in this test's temp root.
    await rm(join(directory, "content", "projects", "example-project.md"));
    await rmdir(join(directory, "content", "projects"));

    const validation = runValidator();

    await expect(validation).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining(
        "Profile content schema valid: content/profile.md",
      ),
      stderr: expect.stringContaining(
        "Project collection validation failed for content/projects:",
      ),
    });
    await expect(validation).rejects.toMatchObject({
      stdout: expect.not.stringContaining("Project collection schema valid:"),
    });
  }, 15_000);

  it("ignores non-Markdown files and directories when checking project entries", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    await writeFile(
      join(directory, "content", "projects", "notes.txt"),
      "This file is not a project and has no frontmatter.\n",
    );
    await mkdir(join(directory, "content", "projects", "archive.md"));

    const result = await runValidator();

    expect(result.stdout).toContain(
      "Project content schema valid: content/projects/example-project.md",
    );
    expect(result.stdout).toContain(
      "Project collection schema valid: content/projects",
    );
    expect(result.stdout).not.toContain("notes.txt");
    expect(result.stdout).not.toContain("archive.md");
    expect(result.stderr).toBe("");
  }, 15_000);

  const projectWithoutName: Record<string, unknown> = { ...projectFrontmatterFixture };
  delete projectWithoutName.name;

  it.each([
    {
      name: "missing project frontmatter",
      source: "Project notes without frontmatter.\n",
      detailPattern: /Markdown must start with plain --- YAML frontmatter/,
    },
    {
      name: "malformed project YAML",
      source: "---\nname: [unterminated\n---\nProject notes.\n",
      detailPattern: /flow sequence/i,
    },
    {
      name: "duplicate project frontmatter keys",
      source: "---\nname: One\nname: Two\n---\nProject notes.\n",
      detailPattern: /unique/i,
    },
    {
      name: "a missing project name",
      source: projectSource(projectWithoutName),
      detailPattern: /name/,
    },
    {
      name: "a project frontmatter body override",
      source: projectSource({ ...projectFrontmatterFixture, body: "Override" }),
      detailPattern: /body/,
    },
    {
      name: "an in-progress project with a completion date",
      source: projectSource({ ...projectFrontmatterFixture, status: "in-progress" }),
      detailPattern: /completionDate/,
    },
  ])(
    "exits with code 1 and identifies $name",
    async ({ source, detailPattern }) => {
      await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
      // Keep the default project valid to prove a later invalid entry fails the command.
      await writeFile(
        join(directory, "content", "projects", "z-invalid-project.md"),
        source,
      );

      const validation = runValidator();

      await expect(validation).rejects.toMatchObject({
        code: 1,
        stdout: expect.stringContaining(
          "Project content schema valid: content/projects/example-project.md",
        ),
        stderr: expect.stringContaining(
          "Project content validation failed for content/projects/z-invalid-project.md:",
        ),
      });
      await expect(validation).rejects.toMatchObject({
        stdout: expect.not.stringContaining("Project collection schema valid:"),
        stderr: expect.stringMatching(detailPattern),
      });
    },
    15_000,
  );

  it("exits with code 1 when a filename cannot become a valid project slug", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    await writeFile(
      join(directory, "content", "projects", "Invalid_Project.md"),
      projectMarkdownFixture,
    );

    const validation = runValidator();

    await expect(validation).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining(
        "Project content validation failed for content/projects/Invalid_Project.md:",
      ),
    });
    await expect(validation).rejects.toMatchObject({
      stdout: expect.not.stringContaining("Project collection schema valid:"),
      stderr: expect.stringMatching(/filename identifier/),
    });
  }, 15_000);

  it("exits with code 1 for duplicate project display orders after validating both files", async () => {
    await writeFile(join(directory, "content", "site.yaml"), siteYamlFixture);
    // Different slugs, but both otherwise-valid files declare order: 0.
    await writeFile(
      join(directory, "content", "projects", "second-project.md"),
      projectMarkdownFixture,
    );

    const validation = runValidator();

    await expect(validation).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining(
        "Project content schema valid: content/projects/example-project.md",
      ),
      stderr: expect.stringContaining(
        "Project collection validation failed for content/projects:",
      ),
    });
    await expect(validation).rejects.toMatchObject({
      stdout: expect.stringContaining(
        "Project content schema valid: content/projects/second-project.md",
      ),
      stderr: expect.stringContaining("Project orders must be unique"),
    });
    await expect(validation).rejects.toMatchObject({
      stdout: expect.not.stringContaining("Project collection schema valid:"),
    });
  }, 15_000);
});

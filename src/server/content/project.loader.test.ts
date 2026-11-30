// @vitest-environment node
import { readdir, readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadProjectsContent } from "@/server/content/project.loader";
import { join } from "node:path";
import {
  projectContentFixture,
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

  it("rads a project as UTF-8 and returns validated data", async () => {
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
});

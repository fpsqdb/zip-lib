import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import * as exfs from "../../src/fs";

describe("fs helper", () => {
    describe("isRootPath", () => {
        it("should correctly identify various root and non-root paths", () => {
            const isWin = process.platform === "win32";

            expect(exfs.isRootPath("d")).toBe(false);
            expect(exfs.isRootPath("/")).toBe(true);
            expect(exfs.isRootPath("\\")).toBe(true);
            expect(exfs.isRootPath("\\test")).toBe(false);
            expect(exfs.isRootPath("/test")).toBe(false);
            expect(exfs.isRootPath("dd:")).toBe(false);
            expect(exfs.isRootPath("D:/test")).toBe(false);

            // Windows-specific drive root cases
            expect(exfs.isRootPath("d:")).toBe(isWin);
            expect(exfs.isRootPath("D:")).toBe(isWin);
            expect(exfs.isRootPath("d:/")).toBe(isWin);
            expect(exfs.isRootPath("D:/")).toBe(isWin);
        });
    });

    describe("pathExists", () => {
        const target1 = path.join(__dirname, "../resources");
        it(target1, async () => {
            const exist = await exfs.pathExists(target1);
            expect(exist).toBe(true);
        });
        const target2 = path.join(__dirname, "../asdfasdfa");
        it(target2, async () => {
            const exist = await exfs.pathExists(target2);
            expect(exist).toBe(false);
        });
        const target3 = path.join(__dirname, "../resources/¹ º » ¼ ½ ¾.txt");
        it(target3, async () => {
            const exist = await exfs.pathExists(target3);
            expect(exist).toBe(true);
        });
    });

    describe("readdirp", () => {
        const target1 = path.join(__dirname, "../resources");
        it(target1, async () => {
            const files = await exfs.readdirp(target1);
            const expectedFiles: string[] = [];
            expectedFiles.push(path.join(target1, "«ταБЬℓσ»"));
            expectedFiles.push(path.join(target1, "name with space/empty folder"));
            expectedFiles.push(path.join(target1, "subfolder/test text.txt"));
            expectedFiles.push(path.join(target1, "subfolder/test.txt"));
            expectedFiles.push(path.join(target1, "subfolder/test.txt - shortcut.lnk"));
            expectedFiles.push(path.join(target1, "¹ º » ¼ ½ ¾.txt"));
            expectedFiles.push(path.join(target1, "src - shortcut.lnk"));
            expectedFiles.push(path.join(target1, "symlink"));
            expectedFiles.push(path.join(target1, "subfolder_symlink"));
            expect(files).toHaveLength(9);
            files.forEach((item) => {
                expect(expectedFiles).toContain(item.path);
            });
        });
        const target2 = path.join(__dirname, "../resources_with_broken_symlink");
        it(target2, async () => {
            const files = await exfs.readdirp(target2);
            const expectedFiles: string[] = [];
            expectedFiles.push(path.join(target2, "test.txt"));
            expectedFiles.push(path.join(target2, "broken_file_symlink"));
            expectedFiles.push(path.join(target2, "broken_folder_symlink"));
            expectedFiles.push(path.join(target2, "broken_folder_symlink2"));
            expect(files).toHaveLength(4);
            files.forEach((item) => {
                expect(expectedFiles).toContain(item.path);
            });
        });
    });

    describe("getFileEntry", () => {
        it("returns a file entry for a regular file", async () => {
            const target = path.join(__dirname, "../resources/¹ º » ¼ ½ ¾.txt");
            const entry = await exfs.getFileEntry(target);

            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(false);
            expect(entry.type).toBe("file");
            expect(entry.mtime).toBeInstanceOf(Date);
            expect(entry.mode).toBeTypeOf("number");
        });

        it("returns a directory entry for a regular folder", async () => {
            const target = path.join(__dirname, "../resources/subfolder");
            const entry = await exfs.getFileEntry(target);

            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(false);
            expect(entry.type).toBe("dir");
            expect(entry.mtime).toBeInstanceOf(Date);
            expect(entry.mode).toBeTypeOf("number");
        });

        it("returns a file entry for a file symbolic link when available", async () => {
            const target = path.join(__dirname, "../resources/symlink");
            const entry = await exfs.getFileEntry(target);
            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(true);
            expect(entry.type).toBe("file");
        });

        it("returns a directory entry for a directory symbolic link when available", async () => {
            const target = path.join(__dirname, "../resources/subfolder_symlink");
            const entry = await exfs.getFileEntry(target);
            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(true);
            expect(entry.type).toBe("dir");
        });

        it("returns a file entry for a file symbolic link when broken", async () => {
            const target = path.join(__dirname, "../resources_with_broken_symlink/broken_file_symlink");
            const entry = await exfs.getFileEntry(target);
            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(true);
            expect(entry.type).toBe("file");
        });

        it("returns a file entry for a directory symbolic link when broken", async () => {
            const target = path.join(__dirname, "../resources_with_broken_symlink/broken_folder_symlink");
            const entry = await exfs.getFileEntry(target);
            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(true);
            expect(entry.type).toBe("file");
        });

        it("returns a directory entry for a directory symbolic link when broken", async () => {
            const target = path.join(__dirname, "../resources_with_broken_symlink/broken_folder_symlink2");
            const entry = await exfs.getFileEntry(target);
            expect(entry.path).toBe(target);
            expect(entry.isSymbolicLink).toBe(true);
            expect(entry.type).toBe("dir");
        });
    });

    describe("ensureFolder", () => {
        const target1 = path.join(__dirname, "../unzips/test/sub folder/sub");
        it(target1, async () => {
            await exfs.ensureFolder(target1);
            const exist = await exfs.pathExists(target1);
            expect(exist).toBe(true);
        });
        const target2 = "/";
        it(target2, async () => {
            const rootExist = await exfs.pathExists(target2);
            await exfs.ensureFolder(target2);
            const exist = await exfs.pathExists(target2);
            expect(exist).toBe(rootExist);
        });
        if (process.platform === "win32") {
            const target3 = "D:";
            it(target3, async () => {
                const rootExist = await exfs.pathExists(target3);
                await exfs.ensureFolder(target3);
                const exist = await exfs.pathExists(target3);
                expect(exist).toBe(rootExist);
            });
            const target4 = "E:/";
            it(target4, async () => {
                const rootExist = await exfs.pathExists(target4);
                await exfs.ensureFolder(target4);
                const exist = await exfs.pathExists(target4);
                expect(exist).toBe(rootExist);
            });
            const target5 = "z:";
            it(target5, async () => {
                const rootExist = await exfs.pathExists(target5);
                await exfs.ensureFolder(target5);
                const exist = await exfs.pathExists(target5);
                expect(exist).toBe(rootExist);
            });
        }
        const target6 = path.join(__dirname, "../unzips/test/sub folder/test:");
        it(target6, async () => {
            try {
                await exfs.ensureFolder(target6);
                const exist = await exfs.pathExists(target6);
                if (process.platform === "win32") {
                    throw new Error(`"${target6}" should be an invalid name on windows`);
                }
                expect(exist).toBe(true);
            } catch (error) {
                if (process.platform !== "win32") {
                    throw error;
                }
            }
        });
    });

    describe("statFolder", () => {
        it("returns undefined for a missing folder", async () => {
            const target = path.join(__dirname, "../unzips/statFolder-missing");
            await exfs.rimraf(target);
            await expect(exfs.statFolder(target)).resolves.toBeUndefined();
        });

        it("returns directory info for a regular folder", async () => {
            const target = path.join(__dirname, "../unzips/statFolder-regular");
            await exfs.ensureFolder(target);

            await expect(exfs.statFolder(target)).resolves.toEqual({
                isDirectory: true,
                isSymbolicLink: false,
            });
        });

        it("returns symlink info for a symbolic-link folder when available", async () => {
            const target = path.join(__dirname, "../resources/subfolder_symlink");
            await expect(exfs.statFolder(target)).resolves.toEqual({
                isDirectory: false,
                isSymbolicLink: true,
                realpath: path.resolve(__dirname, "../resources/subfolder"),
            });
        });

        it("throws when the target exists but is a file", async () => {
            const target = path.join(__dirname, "../resources/¹ º » ¼ ½ ¾.txt");
            await expect(exfs.statFolder(target)).rejects.toThrow(`"${target}" exists and is not a directory.`);
        });

        it("throws when the target is a symlink to a file when available", async () => {
            const target = path.join(__dirname, "../resources/symlink");
            await expect(exfs.statFolder(target)).rejects.toThrow(`"${target}" exists and is not a directory.`);
        });
    });

    describe("rimraf", () => {
        const target1 = path.join(__dirname, "../unzips/test2/sub folder/sub");
        it(target1, async () => {
            await exfs.ensureFolder(target1);
            const target1Root = path.join(__dirname, "../unzips/test2");
            await exfs.rimraf(target1Root);
            const exist = await exfs.pathExists(target1Root);
            expect(exist).toBe(false);
        });
        const target2 = path.join(__dirname, "../unzips/test3/sub folder/sub");
        it(target2, async () => {
            await exfs.rimraf(target2);
            const exist = await exfs.pathExists(target2);
            expect(exist).toBe(false);
        });
        const target3 = "z:";
        it(target3, async () => {
            if (process.platform === "win32") {
                await expect(exfs.rimraf(target3)).rejects.toThrow(
                    `Refuse to recursively delete root, path: "${target3}"`,
                );
                return;
            }
            await exfs.rimraf(target3);
        });

        it("deletes a single file", async () => {
            const target = path.join(__dirname, "../unzips/rimraf-file.txt");
            await exfs.ensureFolder(path.dirname(target));
            await fs.writeFile(target, "rimraf");

            await exfs.rimraf(target);
            await expect(exfs.pathExists(target)).resolves.toBe(false);
        });
    });

    describe("isOutside", () => {
        const baseDir = path.resolve("test-root");

        it("should return false for the exact same directory", () => {
            expect(exfs.isOutside(baseDir, baseDir)).toBe(false);
        });

        it("should return false for a file or subfolder deep inside", () => {
            const insidePath = path.join(baseDir, "subdir", "deep", "file.txt");
            expect(exfs.isOutside(baseDir, insidePath)).toBe(false);
        });

        it("should return true for a path that uses .. to climb out", () => {
            const outsidePath = path.join(baseDir, "..", "external_file.txt");
            expect(exfs.isOutside(baseDir, outsidePath)).toBe(true);
        });

        it("should return false for .. that resolves back to inside the base", () => {
            const safePath = path.join(baseDir, "sub", "..", "file.txt");
            expect(exfs.isOutside(baseDir, safePath)).toBe(false);
        });

        it("should return true for absolute system paths", () => {
            const systemPath = process.platform === "win32" ? "C:\\Windows" : "/etc/passwd";
            expect(exfs.isOutside(baseDir, systemPath)).toBe(true);
        });

        if (process.platform === "win32") {
            it("Windows: should return true for different drive letters", () => {
                const baseOnC = "C:\\App";
                const targetOnD = "D:\\Data";
                expect(exfs.isOutside(baseOnC, targetOnD)).toBe(true);
            });
            it("Windows: should return false for same drive letters", () => {
                const baseOnC = "C:\\App";
                const targetOnC = "C:\\App\\Data";
                expect(exfs.isOutside(baseOnC, targetOnC)).toBe(false);
            });
            it("Windows: should return false and ignore case", () => {
                const baseOnC = "C:\\App";
                const targetOnC = "c:\\app\\Data";
                expect(exfs.isOutside(baseOnC, targetOnC)).toBe(false);
            });
        }

        it("should return true if target escapes via parent dots", () => {
            expect(exfs.isOutside(".", "..")).toBe(true);
            expect(exfs.isOutside("./src", "./test")).toBe(true);
        });

        it("should return false if target is deeper but defined relatively", () => {
            expect(exfs.isOutside(".", "a/b/c")).toBe(false);
        });

        it("should handle deeply nested escapes", () => {
            expect(exfs.isOutside("src/utils", "src/utils/../../tests")).toBe(true);
        });

        it("should handle relative paths correctly by resolving them first", () => {
            expect(exfs.isOutside(".", "..")).toBe(true);
        });

        it("should return true for parent directories or different roots", () => {
            expect(exfs.isOutside("/var/www/html", "/var/www")).toBe(true);
            expect(exfs.isOutside("C:/Folder", "D:/Folder")).toBe(true);
        });

        it("should return false for sub-directories or identical paths", () => {
            expect(exfs.isOutside("/var/www", "/var/www/uploads")).toBe(false);
            expect(exfs.isOutside("/var/www", "/var/www")).toBe(false);
        });

        it("should detect partial name match traps (e.g., /app vs /app-data)", () => {
            expect(exfs.isOutside("/var/www", "/var/www-data")).toBe(true);
        });

        it("should handle path traversal and redundant slashes", () => {
            expect(exfs.isOutside("/var/www", "/var/www/uploads/../../etc")).toBe(true);
            expect(exfs.isOutside("/var//www", "/var/www/..//")).toBe(true);
        });
    });

    describe("realpathExistingPrefix", () => {
        it("identifies parent traversal after a component that does not exist yet", async () => {
            // Windows temp paths can use an 8.3 short-name alias while fs.realpath returns the
            // long name. Start with the canonical path when comparing resolved path strings.
            const sandbox = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "zl-fs-")));
            try {
                const realSandbox = await fs.realpath(sandbox);
                const target = `${sandbox}${path.sep}missing${path.sep}..`;
                expect(await exfs.resolvePathForSymlink(target)).toMatchObject({
                    hasUnresolvedParentTraversal: true,
                });
                expect(await exfs.resolvePathForSymlink(realSandbox)).toEqual({
                    path: realSandbox,
                    hasUnresolvedParentTraversal: false,
                });

                const existing = path.join(sandbox, "existing");
                await fs.mkdir(existing);
                const safeTarget = `${existing}${path.sep}..`;
                expect(await exfs.resolvePathForSymlink(safeTarget)).toEqual({
                    path: realSandbox,
                    hasUnresolvedParentTraversal: false,
                });

                const link = path.join(sandbox, "link");
                await fs.symlink(`missing${path.sep}..`, link);
                expect(await exfs.resolvePathForSymlink(link)).toMatchObject({
                    hasUnresolvedParentTraversal: true,
                });
            } finally {
                await fs.rm(sandbox, { recursive: true, force: true });
            }
        });

        it("resolves a link whose target does not exist", async () => {
            const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "zl-fs-"));
            try {
                await fs.symlink("../escaped.txt", path.join(sandbox, "pwn.txt"));
                const resolved = await exfs.realpathExistingPrefix(path.join(sandbox, "pwn.txt"));
                // The existing prefix is returned as a real path, and on macOS `os.tmpdir()`
                // ("/var/...") is a link to "/private/var/...", so resolve the sandbox first.
                const realSandbox = await fs.realpath(sandbox);
                expect(resolved).toBe(path.join(path.dirname(realSandbox), "escaped.txt"));
            } finally {
                await fs.rm(sandbox, { recursive: true, force: true });
            }
        });

        it("throws ELOOP instead of resolving a chain that is too long", async () => {
            const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), "zl-fs-"));
            try {
                // Every link points at the next one, the last one points at a missing path, so
                // resolving needs more follows than `fs.realpath` allows.
                for (let i = 0; i < 50; i++) {
                    await fs.symlink(i === 49 ? "missing" : `l${i + 1}`, path.join(sandbox, `l${i}`));
                }
                await expect(exfs.realpathExistingPrefix(path.join(sandbox, "l0"))).rejects.toMatchObject({
                    code: "ELOOP",
                });
            } finally {
                await fs.rm(sandbox, { recursive: true, force: true });
            }
        });
    });
});

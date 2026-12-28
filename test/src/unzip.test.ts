import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import * as zl from "../../src";

describe("unzip", () => {
    it("extract a zip file that does not exist", async () => {
        await expect(
            zl.extract(path.join(__dirname, "../not_exist.zip"), path.join(__dirname, "../unzips/not_exist")),
        ).rejects.toMatchObject({
            code: "ENOENT",
        });
    });

    it("extract a zip file", async () => {
        const des = path.join(__dirname, "../unzips/resources");
        await zl.extract(path.join(__dirname, "../unzipResources/resources.zip"), des, {
            overwrite: true,
        });
        await fs.access(path.join(des, "«ταБЬℓσ»"));
        await fs.access(path.join(des, "name with space/empty folder"));
        await fs.access(path.join(des, "subfolder/test text.txt"));
        await fs.access(path.join(des, "subfolder/test.txt"));
        await fs.access(path.join(des, "subfolder/test.txt - shortcut.lnk"));
        await fs.access(path.join(des, "¹ º » ¼ ½ ¾.txt"));
        await fs.access(path.join(des, "src - shortcut.lnk"));
    });

    it("Extract a file that is not in zip format", async () => {
        const des = path.join(__dirname, "../unzips/invalid");
        await expect(
            zl.extract(path.join(__dirname, "../resources/¹ º » ¼ ½ ¾.txt"), des, {
                overwrite: true,
            }),
        ).rejects.toBeDefined();
    });

    it("extract an corrupted zip file", async () => {
        const des = path.join(__dirname, "../unzips/zip_corrupted");
        await expect(
            zl.extract(path.join(__dirname, "../unzipResources/zip_corrupted.zip"), des, {
                overwrite: true,
            }),
        ).rejects.toBeDefined();
    });

    const damagedDataTestName = "rejects damaged file data without an uncaught stream error";
    it(damagedDataTestName, async () => {
        if (process.env.ZIP_LIB_DAMAGED_DATA_CHILD === "1") {
            const directory = process.env.ZIP_LIB_DAMAGED_DATA_DIRECTORY;
            if (!directory) {
                throw new Error("Missing directory for the damaged data child process");
            }
            await expect(
                zl.extract(path.join(directory, "damaged.zip"), path.join(directory, "unpacked")),
            ).rejects.toBeDefined();
            return;
        }

        const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "zip-lib-damaged-file-"));
        const zipPath = path.join(tempDir, "damaged.zip");
        await fs.writeFile(
            zipPath,
            Buffer.from(
                "UEsDBBQAAAgIAAAAIQAc30QhCAAAAGMAAAAFAAAAYS50eHT//////////1BLAQIUAxQAAAgIAAAAIQAc30QhCAAAAGMAAAAFAAAAAAAAAAAAAACkgQAAAABhLnR4dFBLBQYAAAAAAQABADMAAAArAAAAAAA=",
                "base64",
            ),
        );

        const repositoryRoot = path.resolve(__dirname, "../..");

        try {
            const result = spawnSync(
                process.execPath,
                [
                    path.join(repositoryRoot, "node_modules/vitest/vitest.mjs"),
                    "run",
                    __filename,
                    "-t",
                    damagedDataTestName,
                ],
                {
                    cwd: repositoryRoot,
                    encoding: "utf8",
                    env: {
                        ...process.env,
                        ZIP_LIB_DAMAGED_DATA_CHILD: "1",
                        ZIP_LIB_DAMAGED_DATA_DIRECTORY: tempDir,
                    },
                },
            );

            expect(result.error).toBeUndefined();
            expect(result.status, result.stderr).toBe(0);
        } finally {
            await fs.rm(tempDir, { recursive: true, force: true });
        }
    }, 15_000);

    it("file name encoding", async () => {
        const expectedFileName = "¹ º » ¼ ½ ¾.txt";
        await zl.extract(
            path.join(__dirname, "../unzipResources/resources_macos.zip"),
            path.join(__dirname, "../unzips/resources_macos"),
            { overwrite: true },
        );
        await fs.access(path.join(__dirname, "../unzips/resources_macos/", expectedFileName));
    });
});

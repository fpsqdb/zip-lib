import * as fs from "node:fs/promises";
import * as path from "node:path";

export interface FileEntry {
    path: string;
    isSymbolicLink: boolean;
    type: FileType;
    mtime: Date;
    mode: number;
}
export type FolderStat =
    | {
          isDirectory: true;
          isSymbolicLink: false;
      }
    | {
          isDirectory: false;
          isSymbolicLink: true;
          realpath: string;
      };
export type FileType = "file" | "dir";

/**
 * Checks if the target path is outside the specified base directory.
 *
 * @param basePath - The reference directory.
 * @param targetPath - The path to evaluate against the base.
 * @returns `true` if targetPath is outside of basePath.
 */
export function isOutside(basePath: string, targetPath: string): boolean {
    const absoluteBase = path.resolve(basePath);
    const absoluteTarget = path.resolve(targetPath);

    const relative = path.relative(absoluteBase, absoluteTarget);

    return relative.startsWith("..") || path.isAbsolute(relative);
}

export async function readdirp(folder: string): Promise<FileEntry[]> {
    const result: FileEntry[] = [];
    const filePaths = (await fs.readdir(folder)).map((item) => path.join(folder, item));
    const entries = await Promise.all(filePaths.map((filePath) => getFileEntry(filePath)));

    for (const entry of entries) {
        if (!entry.isSymbolicLink && entry.type === "dir") {
            const subFiles = await readdirp(entry.path);
            if (subFiles.length > 0) {
                result.push(...subFiles);
                // If the folder is not empty, don't need to add the folder itself.
                continue;
            }
        }
        result.push(entry);
    }
    return result;
}

export async function getFileEntry(target: string): Promise<FileEntry> {
    const stat = await fs.lstat(target);
    if (stat.isDirectory()) {
        return {
            path: target,
            isSymbolicLink: false,
            type: "dir",
            mtime: stat.mtime,
            mode: stat.mode,
        };
    }

    if (!stat.isSymbolicLink()) {
        return {
            path: target,
            isSymbolicLink: false,
            type: "file",
            mtime: stat.mtime,
            mode: stat.mode,
        };
    }

    // If the path is a link, we must instead use fs.stat() to find out if the
    // link is a directory or not because lstat will always return the stat of
    // the link which is always a file.
    try {
        const actualStat = await fs.stat(target);
        return {
            path: target,
            isSymbolicLink: true,
            type: actualStat.isDirectory() ? "dir" : "file",
            mtime: stat.mtime,
            mode: stat.mode,
        };
    } catch (_error) {
        // link is broken, ignore error
    }

    // If the symlink is broken (points to a non-existent target), fs.stat() fails.
    // We fall back to fs.readlink() to inspect the literal target path string.
    const linkTarget = await fs.readlink(target);
    // Heuristic check: If the target path ends with a slash, we assume it's a directory.
    // Note: This is an approximation since many directory symlinks don't include a trailing slash.
    const fileType: FileType = linkTarget.endsWith("/") || linkTarget.endsWith("\\") ? "dir" : "file";
    return {
        path: target,
        isSymbolicLink: true,
        type: fileType,
        mtime: stat.mtime,
        mode: stat.mode,
    };
}

export async function ensureFolder(folder: string): Promise<FolderStat> {
    // stop at root
    if (folder === path.dirname(folder)) {
        return {
            isDirectory: true,
            isSymbolicLink: false,
        };
    }
    try {
        return await mkdir(folder);
    } catch (error) {
        // ENOENT: a parent folder does not exist yet, continue
        // to create the parent folder and then try again.
        if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
            await ensureFolder(path.dirname(folder));
            return await mkdir(folder);
        }
        // Any other error
        throw error;
    }
}

// Same limit as the one `fs.realpath` uses for links it follows.
const maxSymlinkFollows: number = 40;

/**
 * Resolves the real path of the longest existing prefix of the target and appends the
 * remaining (not yet existing) segments to it.
 *
 * Unlike `fs.realpath`, the target does not have to exist. Unlike `path.resolve`, ".."
 * is not collapsed as text, so links are followed before ".." is applied (POSIX).
 * Links pointing to a path that does not exist yet are followed as well, because the
 * kernel follows them when the path is later opened for writing.
 *
 * @example
 * // "/srv/app/link" is a symlink to "/srv/real"
 * await realpathExistingPrefix("/srv/app/link/file.txt");   // "/srv/real/file.txt"
 * await realpathExistingPrefix("/srv/app/link/new.txt");    // "/srv/real/new.txt", tail does not exist yet
 * await realpathExistingPrefix("/srv/app/missing/new.txt"); // "/srv/app/missing/new.txt", nothing to resolve
 * await realpathExistingPrefix("/srv/app/link/..");         // "/srv", the link is followed before ".."
 * // "/srv/app/dangling" is a symlink to "/srv/not_created_yet"
 * await realpathExistingPrefix("/srv/app/dangling/file.txt"); // "/srv/not_created_yet/file.txt"
 *
 * @param target - The path to resolve.
 * @returns The real path, or `undefined` when no prefix of the path can be resolved.
 * @throws An error with code `ELOOP` when the path needs more links to be followed than
 * `fs.realpath` allows. The path is then unresolvable, so this fails closed instead of
 * returning a path that looks safe.
 */
export async function realpathExistingPrefix(target: string): Promise<string | undefined> {
    const remainder: string[] = [];
    let current = target;
    let symlinkFollows = 0;
    while (true) {
        try {
            const realPath = await fs.realpath(current);
            return remainder.length === 0 ? realPath : path.join(realPath, ...remainder.reverse());
        } catch (error) {
            if (!isMissingPathError(error)) {
                throw error;
            }
            // `fs.realpath` fails with ENOENT when a link points to a path that does not exist,
            // while `fs.lstat` still reports the link itself. Follow such a link manually instead
            // of treating it as a path that does not exist.
            const linkTarget = await readLinkTarget(current);
            if (linkTarget !== undefined) {
                if (++symlinkFollows > maxSymlinkFollows) {
                    // Fail closed: `fs.realpath` refuses such a path too, and the caller must not
                    // treat an unresolvable path as a safe one.
                    const error = new Error(`Too many symbolic links encountered, path: "${target}"`);
                    (error as NodeJS.ErrnoException).code = "ELOOP";
                    throw error;
                }
                // Keep the concatenation raw: `path.join` would collapse ".." as text, but the
                // kernel resolves the links in front of ".." first.
                const linkFolder = path.dirname(current);
                current = path.isAbsolute(linkTarget)
                    ? linkTarget
                    : linkFolder.endsWith(path.sep)
                      ? `${linkFolder}${linkTarget}`
                      : `${linkFolder}${path.sep}${linkTarget}`;
                continue;
            }
            const parent = path.dirname(current);
            if (parent === current) {
                return undefined;
            }
            remainder.push(path.basename(current));
            current = parent;
        }
    }
}

/**
 * Resolves an absolute target in one pass while preserving the meaning of `..` before existing
 * links. If a component does not exist yet, the remaining path is appended textually and flagged
 * when it contains `..`: that component may be created as a symlink by a later archive entry,
 * which would change what `..` refers to.
 */
export async function resolvePathForSymlink(
    target: string,
): Promise<{ path: string; hasUnresolvedParentTraversal: boolean }> {
    const parsedTarget = splitRawPath(target);
    let current = parsedTarget.root;
    const remaining = [...parsedTarget.components];
    let symlinkFollows = 0;

    while (remaining.length > 0) {
        const component = remaining.shift() as string;
        if (component === ".") {
            continue;
        }
        if (component === "..") {
            current = path.dirname(current);
            continue;
        }

        const candidate = path.join(current, component);
        let stat: Awaited<ReturnType<typeof fs.lstat>>;
        try {
            stat = await fs.lstat(candidate);
        } catch (error) {
            if (isMissingPathError(error)) {
                return {
                    path: path.join(current, component, ...remaining),
                    hasUnresolvedParentTraversal: remaining.includes(".."),
                };
            }
            throw error;
        }

        if (!stat.isSymbolicLink()) {
            current = candidate;
            continue;
        }
        if (++symlinkFollows > maxSymlinkFollows) {
            const error = new Error(`Too many symbolic links encountered, path: "${target}"`);
            (error as NodeJS.ErrnoException).code = "ELOOP";
            throw error;
        }

        const linkTarget = await fs.readlink(candidate);
        const parsedLinkTarget = splitRawPath(linkTarget);
        if (path.isAbsolute(linkTarget)) {
            current =
                process.platform === "win32" && parsedLinkTarget.root === path.sep
                    ? path.parse(current).root
                    : parsedLinkTarget.root;
        }
        remaining.unshift(...parsedLinkTarget.components);
    }
    return { path: current, hasUnresolvedParentTraversal: false };
}

function splitRawPath(target: string): { root: string; components: string[] } {
    const root = path.parse(target).root;
    const separator = process.platform === "win32" ? /[\\/]+/ : /\/+/;
    return {
        root,
        components: target
            .slice(root.length)
            .split(separator)
            .filter((component) => component.length > 0),
    };
}

function isMissingPathError(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
    );
}

async function readLinkTarget(target: string): Promise<string | undefined> {
    try {
        const stat = await fs.lstat(target);
        return stat.isSymbolicLink() ? await fs.readlink(target) : undefined;
    } catch (error) {
        if (isMissingPathError(error)) {
            return undefined;
        }
        throw error;
    }
}

export async function pathExists(target: string): Promise<boolean> {
    try {
        await fs.access(target);
        return true;
    } catch (_error) {
        return false;
    }
}

export async function statFolder(folder: string): Promise<FolderStat | undefined> {
    try {
        return await statExistingFolder(folder);
    } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
            return undefined;
        }
        throw error;
    }
}

export async function rimraf(target: string): Promise<void> {
    if (isRootPath(target)) {
        // refuse to recursively delete root
        throw new Error(`Refuse to recursively delete root, path: "${target}"`);
    }
    try {
        const stat = await fs.lstat(target);
        // Folder delete (recursive) - NOT for symbolic links though!
        if (stat.isDirectory() && !stat.isSymbolicLink()) {
            // Children
            const children = await fs.readdir(target);
            await Promise.all(children.map((child) => rimraf(path.join(target, child))));
            // Folder
            await fs.rmdir(target);
            return;
        }

        // Single file delete
        const mode = stat.mode;
        if (!(mode & 128)) {
            // 128 === 0200
            await fs.chmod(target, mode | 128);
        }
        await fs.unlink(target);
    } catch (error) {
        if (typeof error === "object" && error !== null && "code" in error && error.code !== "ENOENT") {
            throw error;
        }
    }
}

async function mkdir(folder: string): Promise<FolderStat> {
    try {
        await fs.mkdir(folder, 0o777);
        return {
            isDirectory: true,
            isSymbolicLink: false,
        };
    } catch (error) {
        // ENOENT: a parent folder does not exist yet or folder name is invalid.
        if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") {
            throw error;
        }
        // Any other error: check if folder exists and
        // return normally in that case if its a folder
        try {
            return await statExistingFolder(folder);
        } catch (_statError) {
            throw error; // rethrow original error
        }
    }
}

async function statExistingFolder(folder: string): Promise<FolderStat> {
    const fileStat = await fs.lstat(folder);
    if (!fileStat.isSymbolicLink()) {
        if (!fileStat.isDirectory()) {
            throw new Error(`"${folder}" exists and is not a directory.`);
        }
        return {
            isDirectory: true,
            isSymbolicLink: false,
        };
    }

    const realFilePath = await fs.realpath(folder);
    const realFileStat = await fs.lstat(realFilePath);
    if (!realFileStat.isDirectory()) {
        throw new Error(`"${folder}" exists and is not a directory.`);
    }
    return {
        isDirectory: false,
        isSymbolicLink: true,
        realpath: realFilePath,
    };
}

// "A"
const charA: number = 65;
// "Z"
const charZ: number = 90;
// "a"
const chara: number = 97;
// "z"
const charz: number = 122;
// ":"
const charColon: number = 58;
// "\"
const charWinSep: number = 92;
// "/"
const charUnixSep: number = 47;
function isDriveLetter(char0: number): boolean {
    return (char0 >= charA && char0 <= charZ) || (char0 >= chara && char0 <= charz);
}
const winSep: string = "\\";
const unixSep: string = "/";
export function isRootPath(target: string): boolean {
    if (!target) {
        return false;
    }
    if (target === winSep || target === unixSep) {
        return true;
    }
    if (process.platform === "win32") {
        if (target.length > 3) {
            return false;
        }
        return (
            isDriveLetter(target.charCodeAt(0)) &&
            target.charCodeAt(1) === charColon &&
            (target.length === 2 || target.charCodeAt(2) === charWinSep || target.charCodeAt(2) === charUnixSep)
        );
    }
    return false;
}

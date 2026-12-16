/**
 * Promote an existing page (and its entire visible subtree) into a new
 * Vault-backed Space (`data/vault/<slug>/`).
 *
 * Handles both Folio parent shapes:
 *  - leaf page `dir/foo.md` with sibling folder `dir/foo/`
 *  - directory-index page `dir/foo/index.md` with children inside `dir/foo/`
 *
 * Respects page-level access restrictions via `resolveCopyScope`: restricted
 * descendants the caller cannot read are never copied into the new space.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SpaceInfo, User } from '../shared/contracts.js';
import * as authStore from './auth/store.js';
import * as session from './auth/session.js';
import { resolveCopyScope } from './copyScope.js';
import { badRequest, forbidden } from './errors.js';
import * as git from './git.js';
import * as gitSync from './gitSync.js';
import * as storage from './storage.js';

export interface PromotePageOptions {
  /** Name for the new space; defaults to the source page's title. */
  spaceName?: string;
  /** When true, moves the original page subtree to Trash after promotion (defaults to false: keep original). */
  removeSource?: boolean;
}

export interface PromotePageResult {
  space: SpaceInfo;
  promotedPages: number;
  skippedRestricted: number;
  sourceRemoved: boolean;
}

/**
 * Strips Folio's `id:` line from a YAML frontmatter block so files copied into
 * a new light-footprint Vault space get clean fresh IDs on scan without
 * colliding with the source space's page IDs.
 */
export function stripFrontmatterId(markdown: string): string {
  const m = /^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/.exec(markdown);
  if (!m) return markdown;
  const lines = m[2].split(/\r?\n/).filter((line) => !/^id\s*:/i.test(line));
  const rest = markdown.slice(m[0].length);
  if (lines.every((l) => l.trim() === '')) return rest;
  return `${m[1]}${lines.join('\n')}${m[3]}${rest}`;
}

/**
 * When a leaf page `foo.md` with sibling folder `foo/` becomes the new space's
 * root `index.md`, links pointing into `./foo/...` or `foo/...` now live at
 * `./...` of the new space root.
 */
export function rewritePromotedRootLinks(markdown: string, leafStem: string | null): string {
  if (!leafStem) return markdown;
  const escaped = leafStem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const linkRe = new RegExp(`(\\]\\()(\\.\\/)?${escaped}\\/`, 'g');
  return markdown.replace(linkRe, '$1./');
}

function isSpaceRootPage(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  return norm === 'index.md' || norm === 'index.mdx' || norm === 'README.md';
}

function leafStemOf(relPath: string): string {
  const base = path.basename(relPath);
  if (base.endsWith('.table.md')) return base.slice(0, -'.table.md'.length);
  if (base.endsWith('.form.md')) return base.slice(0, -'.form.md'.length);
  if (base.endsWith('.excalidraw.svg')) return base.slice(0, -'.excalidraw.svg'.length);
  return base.replace(/\.[^.]+$/, '');
}

async function dirExists(dirAbs: string): Promise<boolean> {
  try {
    return (await fs.stat(dirAbs)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Copies a directory subtree from `srcDir` into `destDir`, skipping any file
 * whose absolute path is in `skipAbsPaths` (the root index file itself or any
 * restricted descendant page the caller may not read).
 */
async function copyVisibleSubtree(
  srcDir: string,
  destDir: string,
  skipAbsPaths: ReadonlySet<string>,
  counts: { copiedFiles: number; skipped: number },
): Promise<void> {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  await fs.mkdir(destDir, { recursive: true });
  for (const dirent of entries) {
    if (dirent.name === '.git' || dirent.name.startsWith('.folio-tmp-')) continue;
    const srcAbs = path.join(srcDir, dirent.name);
    if (skipAbsPaths.has(srcAbs)) {
      counts.skipped++;
      continue;
    }
    const destAbs = path.join(destDir, dirent.name);
    if (dirent.isDirectory()) {
      // Artifact folders (`*.artifact/`) are copied whole when not restricted.
      if (dirent.name.endsWith('.artifact')) {
        await fs.cp(srcAbs, destAbs, { recursive: true });
        counts.copiedFiles++;
      } else {
        await copyVisibleSubtree(srcAbs, destAbs, skipAbsPaths, counts);
      }
    } else if (dirent.isFile()) {
      if (dirent.name.endsWith('.md') || dirent.name.endsWith('.mdx')) {
        const raw = await fs.readFile(srcAbs, 'utf8');
        await fs.writeFile(destAbs, stripFrontmatterId(raw), 'utf8');
      } else {
        await fs.copyFile(srcAbs, destAbs);
      }
      counts.copiedFiles++;
    }
  }
}

/**
 * Promotes `pageId` (and all visible child pages under it) into a brand-new
 * Vault-backed Space (`data/vault/<slug>/`). Keeps the original page by default
 * (`removeSource = false`); when `removeSource = true`, moves the original
 * subtree to Trash after verifying editor access.
 */
export async function promotePageToSpace(
  pageId: string,
  user: User,
  opts: PromotePageOptions = {},
): Promise<PromotePageResult> {
  const source = await storage.requireEntry(pageId);
  if (source.kind !== 'doc') {
    throw badRequest('only a document page can be promoted to a space');
  }
  if (isSpaceRootPage(source.relPath)) {
    throw badRequest('cannot promote a space root page to a new space');
  }
  if (storage.isUnderTemplates(source.relPath) || source.relPath.startsWith('.agent/')) {
    throw badRequest('cannot promote a template or .agent page to a space');
  }

  const removeSource = opts.removeSource === true;
  if (removeSource) {
    const role = await session.effectivePageRole(user, source);
    if (!role || (role !== 'editor' && role !== 'admin')) {
      throw forbidden('editor role on the source page is required to remove it after promotion');
    }
  }

  const scope = await resolveCopyScope(user, source, true);
  if (scope.hiddenPageIds.has(source.id)) {
    throw forbidden('no access to this page');
  }

  // Resolve absolute paths of every restricted descendant so they are never copied.
  const skipAbsPaths = new Set<string>();
  for (const hiddenId of scope.hiddenPageIds) {
    const hiddenEntry = await storage.getEntry(hiddenId);
    if (hiddenEntry) skipAbsPaths.add(hiddenEntry.absPath);
  }

  const spaceName = (opts.spaceName ?? '').trim() || source.title;
  const newSpace = await storage.createSpace(spaceName, user.id, {
    starterTemplates: false,
    vaultBacked: true,
  });
  await authStore.setMembership(newSpace.slug, user.id, 'admin');

  const destRootAbs = storage.getSpaceDir(newSpace.slug);
  const leafStem = source.isIndex ? null : leafStemOf(source.relPath);
  const srcChildrenDir = source.isIndex
    ? path.dirname(source.absPath)
    : path.join(path.dirname(source.absPath), leafStem!);

  // Write the promoted page as the new space's root `index.md`.
  const freshBody = await storage.readFreshDocBody(source.id);
  const promotedRootBody = rewritePromotedRootLinks(stripFrontmatterId(freshBody), leafStem);
  await fs.writeFile(path.join(destRootAbs, 'index.md'), promotedRootBody, 'utf8');

  const counts = { copiedFiles: 1, skipped: 0 };
  if (await dirExists(srcChildrenDir)) {
    // When promoting `dir/index.md`, exclude the index file itself from the children walk.
    const childSkip = new Set(skipAbsPaths);
    if (source.isIndex) childSkip.add(source.absPath);
    await copyVisibleSubtree(srcChildrenDir, destRootAbs, childSkip, counts);
  }

  await git.commitAll(storage.getRepoDir(newSpace.slug), `init: promote "${source.title}" to space ${newSpace.slug}`, {
    name: user.name,
    email: user.email,
  });
  await storage.scanSpace(newSpace.slug);
  gitSync.noteActivity(newSpace.slug);

  let sourceRemoved = false;
  if (removeSource) {
    await storage.deletePage(source.id, user.id, async (entry) => {
      const role = await session.effectivePageRole(user, entry);
      if (!role || (role !== 'editor' && role !== 'admin')) {
        throw forbidden('editor role required to remove source page');
      }
    });
    gitSync.noteActivity(source.space);
    sourceRemoved = true;
  }

  const refreshed = (await storage.getSpaceInfo(newSpace.slug)) ?? newSpace;
  return {
    space: refreshed,
    promotedPages: refreshed.pageCount,
    skippedRestricted: counts.skipped,
    sourceRemoved,
  };
}

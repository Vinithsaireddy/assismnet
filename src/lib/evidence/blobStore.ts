import fs from "fs";
import path from "path";

const ALLOWED_EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/webm": "webm",
  "video/mp4": "mp4",
};

export interface IEvidenceBlobStore {
  saveBlob(
    sessionId: string,
    evidenceId: string,
    mimeType: string,
    buffer: Buffer
  ): Promise<string>;

  readBlob(storageKey: string): Promise<Buffer | null>;
}

/**
 * Private filesystem evidence blob store located outside Next.js `public/` directory
 * (`prisma/evidence_store/`), preventing unauthenticated direct static URL access.
 * Includes strict path-traversal sanitization.
 */
export class PrivateFileEvidenceStore implements IEvidenceBlobStore {
  private readonly baseDir: string;

  constructor(customBaseDir?: string) {
    this.baseDir =
      customBaseDir ?? path.resolve(process.cwd(), "prisma", "evidence_store");
  }

  private sanitizeSegment(input: string): string {
    return input.replace(/[^a-zA-Z0-9_-]/g, "_");
  }

  async saveBlob(
    sessionId: string,
    evidenceId: string,
    mimeType: string,
    buffer: Buffer
  ): Promise<string> {
    const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
    const ext = ALLOWED_EXTENSION_BY_MIME[cleanMime] ?? "bin";
    const safeSession = this.sanitizeSegment(sessionId);
    const safeId = this.sanitizeSegment(evidenceId);

    const relativeKey = `${safeSession}/${safeId}.${ext}`;
    const fullPath = path.resolve(this.baseDir, relativeKey);

    // Path traversal defense: verify fullPath stays inside baseDir
    if (!fullPath.startsWith(path.resolve(this.baseDir))) {
      throw new Error("Invalid storage path traversal rejected");
    }

    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    return relativeKey;
  }

  async readBlob(storageKey: string): Promise<Buffer | null> {
    const normalizedRoot = path.resolve(this.baseDir);
    const fullPath = path.resolve(normalizedRoot, storageKey);
    if (!fullPath.startsWith(normalizedRoot)) {
      return null;
    }
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return fs.readFileSync(fullPath);
  }
}

/**
 * In-memory evidence blob store for fast unit & integration tests without disk artifacts.
 */
export class InMemoryEvidenceStore implements IEvidenceBlobStore {
  private blobs = new Map<string, Buffer>();

  async saveBlob(
    sessionId: string,
    evidenceId: string,
    mimeType: string,
    buffer: Buffer
  ): Promise<string> {
    const cleanMime = mimeType.split(";")[0].trim().toLowerCase();
    const ext = ALLOWED_EXTENSION_BY_MIME[cleanMime] ?? "bin";
    const key = `${sessionId}/${evidenceId}.${ext}`;
    this.blobs.set(key, Buffer.from(buffer));
    return key;
  }

  async readBlob(storageKey: string): Promise<Buffer | null> {
    return this.blobs.get(storageKey) ?? null;
  }
}

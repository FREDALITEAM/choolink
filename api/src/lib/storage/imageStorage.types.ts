export interface StoredObject {
  data: Buffer;
  contentType: string;
}

export interface ImageStorageAdapter {
  /** Persist the buffer, return the key/path to store in the DB. */
  upload(buffer: Buffer, originalName: string, folder?: string): Promise<string>;
  /** Remove a previously uploaded object, given the stored key/path. */
  delete(stored: string): Promise<void>;
  /** Read an object back (for private files streamed through the API). */
  download(stored: string): Promise<StoredObject>;
}

// Next's own cache, with one change. next.config.mjs sets isrFlushToDisk: false so pages rendered on request (/post,
// /user, /blog/tag, ...) can't fill the disk. But pages prerendered at build (/, /leaderboard, ...) are still READ from
// disk once they leave the memory cache, so without writes visitors would get the copy from the last deploy.
// This handler lets a refresh overwrite a file the build already created, and never creates new ones.
const { existsSync } = require('fs');
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default;

const EXTENSION = { APP_PAGE: '.html', APP_ROUTE: '.body' };

module.exports = class PrerenderedOnlyDiskCache extends FileSystemCache {
    constructor(ctx) {
        super(ctx);
        // Shares Next's module-level memory cache; only used for writes.
        this.diskWriter = new FileSystemCache({ ...ctx, flushToDisk: true });
    }

    async set(key, data, ctx) {
        const extension = data && EXTENSION[data.kind];
        if (extension && existsSync(this.getFilePath(key + extension, data.kind))) {
            return this.diskWriter.set(key, data, ctx);
        }
        return super.set(key, data, ctx);
    }
};

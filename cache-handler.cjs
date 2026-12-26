// Next's own cache, with one change. next.config.mjs sets isrFlushToDisk: false so pages rendered on request (/post,
// /user, /blog/tag, ...) can't fill the disk. But pages prerendered at build (/, /leaderboard, ...) are still READ from
// disk once they leave the memory cache, so without writes visitors would get the copy from the last deploy.
// This handler writes a refreshed page to disk only when the build prerendered it, so the disk use has a fixed limit.
const { existsSync } = require('fs');
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default;

const EXTENSION = { APP_PAGE: '.html', APP_ROUTE: '.body' };

// Next 15.5.31 stores refreshed pages apart from the build's, under /route-cache/<kind>/<hash>/$/<page>.
const buildKey = (key) => (key.startsWith('/route-cache/') ? key.slice(key.indexOf('/$/') + 2) : key);

module.exports = class PrerenderedOnlyDiskCache extends FileSystemCache {
    constructor(ctx) {
        super(ctx);
        // Shares Next's module-level memory cache; only used for writes.
        this.diskWriter = new FileSystemCache({ ...ctx, flushToDisk: true });
    }

    async set(key, data, ctx) {
        const extension = data && EXTENSION[data.kind];
        if (extension && existsSync(this.getFilePath(buildKey(key) + extension, data.kind))) {
            return this.diskWriter.set(key, data, ctx);
        }
        return super.set(key, data, ctx);
    }
};

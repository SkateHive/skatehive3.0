# Skatehive 3.0 - Production Deployment Guide

## Prerequisites

- Node.js 18+ or 20+
- pnpm package manager
- PostgreSQL database (Supabase recommended)
- Domain with SSL certificate
- Email account with SMTP access (for transactional emails)

## Environment Variables

### Required Variables

Copy `.env.example` to `.env.local` and configure the following:

#### 1. Hive Blockchain
```bash
HIVE_POSTING_KEY=              # Posting key for app's service account
HIVE_ACCOUNT_CREATOR=          # Account name for creating new Hive accounts
HIVE_ACTIVE_KEY=               # Active key for account creation
DEFAULT_HIVE_POSTING_ACCOUNT=  # Default account for lite user posts
DEFAULT_HIVE_POSTING_KEY=      # Posting key for default account
```

#### 2. Database (Supabase)
```bash
NEXT_PUBLIC_SUPABASE_URL=      # Your Supabase project URL
NEXT_PUBLIC_SUPABASE_PUBLIC_KEY= # Anon/public key
SUPABASE_SERVICE_ROLE_KEY=     # Service role key (server-side only)
DATABASE_URL=                  # PostgreSQL connection string
```

#### 3. Authentication & Security
```bash
JWT_SECRET=                    # Generate: openssl rand -base64 64
VIP_PEPPER=                    # Generate: openssl rand -hex 32
USERBASE_KEY_ENCRYPTION_SECRET= # Generate: uuidgen | tr '[:upper:]' '[:lower:]'
```

#### 4. Email (SMTP)
```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
EMAIL_USER=                    # Your email address
EMAIL_PASS=                    # App password (for Gmail)
EMAIL_RECOVERYACC=             # Recovery email address
```

#### 5. Web3/Blockchain
```bash
NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID= # From https://cloud.walletconnect.com
NEXT_PUBLIC_ALCHEMY_KEY=              # From https://alchemy.com
NEXT_PUBLIC_ONCHAINKIT_API_KEY=       # From Coinbase
```

#### 6. File Storage (IPFS)
Skatehive pins to its own IPFS (Kubo) node through a Pinata-compatible pin
service at `https://pin.skatehive.app` and serves files from the gateway
`https://ipfs.skatehive.app`. Pinata itself is no longer used for uploads or
the gateway; the `PINATA_*` variable names are kept because the API is
compatible.
```bash
PINATA_JWT=                    # Per-client token issued by the Skatehive pin service (not a pinata.cloud key)
NEXT_PUBLIC_PINATA_API_URL=https://pin.skatehive.app   # Pinata-compatible pinning API base URL
NEXT_PUBLIC_IPFS_GATEWAY=ipfs.skatehive.app            # IPFS gateway domain
```

#### 7. Farcaster Integration
```bash
NEYNAR_API_KEY=                # From https://neynar.com
```

#### 8. Application Configuration
```bash
NEXT_PUBLIC_BASE_URL=          # Your production URL (https://skatehive.app)
NEXT_PUBLIC_THEME=skatehive
NEXT_PUBLIC_ADMIN_USERS=       # Comma-separated admin usernames
```

### Optional Variables
```bash
GIPHY_API_KEY=                 # For GIF selector feature
SIGNER_URL=                    # For VIP signup flow
SIGNER_TOKEN=                  # For VIP signup authentication
```

## Database Setup

### 1. Run Migrations

Ensure all database tables are created:
- `userbase_users`
- `userbase_sessions`
- `userbase_identities`
- `userbase_hive_keys`
- `userbase_soft_posts`
- `userbase_soft_votes`
- `userbase_sponsorships`

### 2. Set Up Row Level Security (RLS)

Enable RLS on all tables and configure appropriate policies in Supabase.

### 3. Database Indexes

Ensure indexes are created for:
- Session lookups (`userbase_sessions.refresh_token_hash`)
- User lookups (`userbase_users.email`, `userbase_users.handle`)
- Identity lookups (`userbase_identities.user_id`, `userbase_identities.provider_user_id`)
- Soft posts/votes (`userbase_soft_posts.user_id`, `userbase_soft_votes.user_id`)

## Build & Deployment

### 1. Install Dependencies
```bash
pnpm install
```

### 2. Type Check
```bash
pnpm type-check
```

### 3. Build for Production
```bash
pnpm build
```

### 4. Start Production Server
```bash
pnpm start
```

## Deployment Platforms

### Skatehive production (current setup)

`skatehive.app` (and `www`) runs on Skatehive's own OVH server: the app is
built into a Docker image from GitHub and served behind nginx with CDN-style
caching. `api.skatehive.app` (the separate skatehive-api repo) runs on the same
server. Vercel no longer serves these domains.

**Merging to `main` deploys.** An auto-deploy on the server checks `main` of
skatehive3.0 and skatehive-api every 2 minutes. When it moved, it runs the
install script (Docker build with cache, about 1.5 to 7 minutes) and swaps the
container. If the new container doesn't come up healthy, or `/manifest.json`
doesn't answer 200 (a check that `public/` shipped), it rolls back to the
previous image on its own. A commit that failed is not retried until `main`
moves again. Log: `/var/log/skatehive-autodeploy.log` on the server.

The image uses Next's `output: 'standalone'`: `.next/standalone` with
`.next/static` and the contents of `public/` copied next to `server.js`.

A manual run is still possible on the server:
`sudo /home/ubuntu/kit13/server/install-web.sh site` (or `api`).

Production env vars live on the server in `/opt/web/<app>/app.env` (root, mode
600), not in the Vercel dashboard, and they don't change on their own. **Before
merging anything that needs a new or changed env var, ask whoever runs the
server to add it first**, or the auto-deploy ships code without its config.

`dev.skatehive.app` and preview builds still deploy on Vercel.

### Self-Hosted (generic)

1. Set up a server with Node.js 18+
2. Clone repository
3. Copy `.env.local` with production values
4. Run build: `pnpm build`
5. Use PM2 or similar process manager:
   ```bash
   pm2 start pnpm --name "skatehive" -- start
   ```
6. Set up nginx reverse proxy with SSL

## Post-Deployment Checklist

### Security
- [ ] All environment variables are set correctly
- [ ] No secrets are committed to git
- [ ] Database has proper RLS policies
- [ ] HTTPS is enabled with valid SSL certificate
- [ ] CORS policies are configured correctly

### Functionality
- [ ] User registration works (email, Farcaster, wallet)
- [ ] Lite accounts can post comments and create snaps
- [ ] Sponsored accounts can post with their own username
- [ ] Voting works for all account types
- [ ] Image/video uploads work correctly
- [ ] Email delivery works (registration, key backups)
- [ ] Profile merging works correctly

### Performance
- [ ] Static pages are generated correctly
- [ ] Images are optimized and cached
- [ ] API routes respond quickly (<500ms for most requests)
- [ ] Database queries are optimized with indexes

### Monitoring
- [ ] Set up error tracking (Sentry, LogRocket, etc.)
- [ ] Monitor API endpoint response times
- [ ] Track user registration and engagement metrics
- [ ] Set up database performance monitoring
- [ ] Configure uptime monitoring

## Cron Jobs

In Skatehive production these run from the server's crontab (Vercel Cron is
off; the `crons` entry still in `vercel.json` is legacy):
- `skatehive.app/api/cron` — daily at 00:00 UTC (scheduled posts, etc.)
- `api.skatehive.app/api/cron/highest-paid` — every 30 minutes

For a self-hosted install, set up the following cron jobs:

### 1. Process Pending Sponsorships
```bash
# Run every 5 minutes
*/5 * * * * curl https://your-domain.com/api/userbase/sponsorships/process
```

### 2. Retry Failed Soft Posts/Votes
```bash
# Run hourly
0 * * * * curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-domain.com/api/userbase/soft-posts/retry
0 * * * * curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://your-domain.com/api/userbase/soft-votes/retry
```

## Rollback Procedure

If you need to rollback to a previous version:

### Skatehive production (OVH server)
1. Revert the bad change on `main`; the auto-deploy ships the revert within a
   few minutes.
2. A deploy that fails its health check already rolls back by itself. To pin a
   previous commit by hand, run the install script on the server for that ref.

(Vercel "Promote to Production" only applies to `dev.skatehive.app` now.)

### Self-Hosted
1. Stop the current process: `pm2 stop skatehive`
2. Checkout previous version: `git checkout <previous-commit>`
3. Rebuild: `pnpm build`
4. Restart: `pm2 restart skatehive`

## Monitoring & Alerts

### Key Metrics to Monitor

1. **User Activity**
   - New registrations per day
   - Active users per day
   - Posts/comments created per day
   - Sponsorship conversion rate

2. **System Health**
   - API response times (p50, p95, p99)
   - Error rates per endpoint
   - Database connection pool usage
   - Memory/CPU usage

3. **Business Metrics**
   - Lite account → sponsored account conversion rate
   - Email delivery success rate
   - Hive account creation success rate
   - IPFS upload success rate

### Recommended Tools

- **Error Tracking**: Sentry
- **Performance**: New Relic (or nginx/container metrics on the server)
- **Uptime**: UptimeRobot or Pingdom
- **Logs**: Logtail or Papertrail
- **Database**: Supabase built-in monitoring

## Troubleshooting

### Build Fails

1. Clear cache: `rm -rf .next`
2. Reinstall dependencies: `rm -rf node_modules && pnpm install`
3. Check TypeScript errors: `pnpm type-check`

### Database Connection Issues

1. Verify `DATABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
2. Check Supabase project status
3. Verify network connectivity and firewall rules

### Email Not Sending

1. Verify SMTP credentials
2. Check Gmail security settings (enable "Less secure app access" or use App Password)
3. Test SMTP connection manually

### Hive Operations Failing

1. Verify posting keys are correct
2. Check Hive node connectivity
3. Ensure sufficient Resource Credits (RC) on posting accounts

## Security Best Practices

1. **Never commit secrets** - Use `.env.local` and keep it out of git
2. **Rotate keys regularly** - Especially JWT_SECRET and encryption keys
3. **Use HTTPS** - Always encrypt traffic in production
4. **Monitor for suspicious activity** - Set up alerts for unusual patterns
5. **Keep dependencies updated** - Run `pnpm audit` regularly
6. **Enable rate limiting** - Protect API endpoints from abuse
7. **Backup database** - Regular automated backups of PostgreSQL

## Support

For issues or questions:
- GitHub Issues: https://github.com/skatehive/skatehive3.0/issues
- Discord: [Your Discord Link]
- Email: [Your Support Email]

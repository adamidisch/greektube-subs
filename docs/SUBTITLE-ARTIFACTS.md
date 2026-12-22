# Subtitle artifact storage (7.46.11)

The Vercel Blob store can be unavailable independently of the app. New canonical checkpoints, frozen owner sources, validated Greek drafts, pending subtitle reviews and approved tracks now use private `public.subtitle_artifacts` in the same Neon database as their manifests. Existing object paths remain stable. Reads verify exact JSON SHA-256; only a missing row may consult the legacy Blob reader. A database outage or corrupt Neon row cannot be masked by a stale Blob copy. The published-subtitles Neon + private GitHub writer and confirmation rules are unchanged.

Deployment order:
1. Run the isolated artifact tests and the normal build/CI. Apply additive migration `db/migrations/20261222_subtitle_artifacts.sql` once through the authenticated GreekTube Neon connector before deploying. It creates a new private table; no historical rows, Blob objects or published versions are changed.
2. Deploy after checks. Existing versions must retain their confirmed content hashes. Use the normal authenticated source-import UI for a reviewed pair, including existing videos. No administrator authentication, timing, numeric, readability or publication gates are relaxed.
3. Verify both published bodies and the mirror pointer, the ready transcript and the manifest. Preview deployments cannot write the new artifacts. No model or scheduled job is invoked by migration.

Old Blob-only data is still readable when the old store responds; it is not reconstructed or deleted during an outage. A verified old checkpoint is copied to Neon when the normal workflow next writes it. Old source/draft/review artifacts remain legacy reads until re-created by their existing authorized flow. Published snapshots already confirmed in Neon/GitHub remain served independently. Do not remove the legacy reader or old store before reconciling its recoverable content.

Rollback: leave the additive Neon table intact. A previous app build continues to serve confirmed published subtitles; it will not understand the new draft/checkpoint storage, so pause admin editing/imports until the fixed build is restored. Never delete or overwrite publications to roll back an app deployment.

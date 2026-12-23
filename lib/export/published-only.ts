/**
 * Videos published through owner delivery or the auto pipeline live only in published_subtitles.
 * They have no ready row in video_transcripts, so the export list must add them separately.
 */
export type LibraryMeta = { category: string; speaker: string; title: string; channel: string; duration: number };
export type PublicationRow = { video_id: string; transcript_version: number; content_hash: string; published_at: string | Date };
export type ExportRow = { video_id: string; title: string; channel: string; duration: number; transcript_version: number; updated_at: string };

export function publishedOnlyRows(
  publications: PublicationRow[],
  readyIds: ReadonlySet<string>,
  library: ReadonlyMap<string, LibraryMeta>,
  held: (videoId: string, version: number, contentHash: string) => boolean,
): ExportRow[] {
  return publications.flatMap(row => {
    const version = Number(row.transcript_version);
    const meta = library.get(row.video_id);
    // Only listed videos leave GreekTube, and never a revision that failed quality checks.
    if (!meta || readyIds.has(row.video_id) || held(row.video_id, version, row.content_hash)) return [];
    return [{
      video_id: row.video_id, title: meta.title, channel: meta.channel, duration: meta.duration,
      transcript_version: version, updated_at: new Date(row.published_at).toISOString(),
    }];
  });
}

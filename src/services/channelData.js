export const normalizeChannelData = (input) => {
  if (!input) return null;
  if (Array.isArray(input)) {
    return { channel: null, videos: input };
  }
  if (input.videos && Array.isArray(input.videos)) {
    return { channel: input.channel || null, videos: input.videos };
  }
  if (input.items && Array.isArray(input.items)) {
    return { channel: input.channel || null, videos: input.items };
  }
  return null;
};

const collectFields = (videos) => {
  const fields = new Set();
  videos.forEach((v) => {
    Object.keys(v || {}).forEach((k) => fields.add(k));
  });
  return Array.from(fields);
};

const numericFields = (videos, fields) => {
  const numeric = [];
  fields.forEach((field) => {
    const vals = videos.map((v) => Number(v?.[field])).filter((n) => !Number.isNaN(n));
    if (vals.length >= Math.max(1, Math.floor(videos.length * 0.4))) numeric.push(field);
  });
  return numeric;
};

export const buildChannelSummary = (data) => {
  if (!data?.videos?.length) return '';
  const { channel, videos } = data;
  const fields = collectFields(videos);
  const numeric = numericFields(videos, fields);
  const sampleTitles = videos
    .map((v) => v?.title)
    .filter(Boolean)
    .slice(0, 4)
    .map((t) => `"${t}"`)
    .join(', ');
  const dates = videos
    .map((v) => v?.release_date)
    .filter(Boolean)
    .map((d) => new Date(d))
    .filter((d) => !Number.isNaN(d.valueOf()))
    .sort((a, b) => a - b);
  const dateRange =
    dates.length > 1
      ? `${dates[0].toISOString().slice(0, 10)} → ${dates[dates.length - 1].toISOString().slice(0, 10)}`
      : dates.length === 1
      ? dates[0].toISOString().slice(0, 10)
      : 'unknown';

  return [
    '**YouTube Channel JSON Loaded**',
    `Channel: ${channel?.title || 'Unknown'} (${channel?.channel_url || 'n/a'})`,
    `Videos: ${videos.length}`,
    `Date range: ${dateRange}`,
    `Fields: ${fields.join(', ')}`,
    numeric.length ? `Numeric fields: ${numeric.join(', ')}` : 'Numeric fields: none detected',
    sampleTitles ? `Sample titles: ${sampleTitles}` : null,
  ]
    .filter(Boolean)
    .join('\n');
};

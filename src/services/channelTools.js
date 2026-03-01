import { z } from 'zod';

const normalizeKey = (val) =>
  String(val || '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');

const resolveField = (videos, field) => {
  if (!videos?.length) return field;
  const keys = Object.keys(videos[0] || {});
  if (keys.includes(field)) return field;
  const target = normalizeKey(field);
  return keys.find((k) => normalizeKey(k) === target) || field;
};

const numericValues = (videos, field) =>
  videos
    .map((v) => Number(v?.[field]))
    .filter((n) => !Number.isNaN(n));

const median = (sorted) =>
  sorted.length % 2 === 0
    ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : sorted[Math.floor(sorted.length / 2)];

const fmt = (n) => +Number(n).toFixed(4);

export const CHANNEL_TOOL_DECLARATIONS = [
  {
    name: 'plot_metric_vs_time',
    description:
      'Plot a numeric metric over time using the currently loaded YouTube channel JSON data.',
    parameters: {
      type: 'OBJECT',
      properties: {
        metric: {
          type: 'STRING',
          description:
            'The numeric field to plot (e.g., "view_count", "like_count", "comment_count", "duration").',
        },
      },
      required: ['metric'],
    },
  },
  {
    name: 'play_video',
    description:
      'Select a video from the loaded channel JSON using a title match, ordinal, or "most viewed" rule.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description:
            'User intent, such as a title phrase ("asbestos"), an ordinal ("first", "third"), or "most viewed".',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'compute_stats_json',
    description:
      'Compute mean, median, std, min, max, and count for a numeric field in the loaded channel JSON.',
    parameters: {
      type: 'OBJECT',
      properties: {
        field: {
          type: 'STRING',
          description:
            'Numeric field name in the channel JSON (e.g., "view_count", "like_count", "comment_count", "duration").',
        },
      },
      required: ['field'],
    },
  },
  {
    name: 'generateImage',
    description:
      'Generate a new image from a prompt and an anchor image (base64 or last-user-image reference).',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING', description: 'Image generation prompt.' },
        anchor_image: {
          type: 'STRING',
          description:
            'Base64 image data or the string "LAST_USER_IMAGE" to reference the most recent user image.',
        },
      },
      required: ['prompt', 'anchor_image'],
    },
  },
];

const plotSchema = z.object({ metric: z.string().min(1) });
const playSchema = z.object({ query: z.string().min(1) });
const statsSchema = z.object({ field: z.string().min(1) });
const imageSchema = z.object({ prompt: z.string().min(1), anchor_image: z.string().min(1) });

export const CHANNEL_TOOL_SCHEMAS = {
  plot_metric_vs_time: plotSchema,
  play_video: playSchema,
  compute_stats_json: statsSchema,
  generateImage: imageSchema,
};

const pickOrdinal = (query) => {
  const normalized = query.toLowerCase();
  const ordinals = [
    ['first', 1],
    ['second', 2],
    ['third', 3],
    ['fourth', 4],
    ['fifth', 5],
    ['sixth', 6],
    ['seventh', 7],
    ['eighth', 8],
    ['ninth', 9],
    ['tenth', 10],
  ];
  for (const [word, num] of ordinals) {
    if (normalized.includes(word)) return num;
  }
  const match = normalized.match(/\b(\d+)(st|nd|rd|th)\b/);
  if (match) return Number(match[1]);
  return null;
};

const sortByReleaseDateDesc = (videos) =>
  [...videos].sort((a, b) => {
    const da = new Date(a.release_date || 0).valueOf();
    const db = new Date(b.release_date || 0).valueOf();
    return db - da;
  });

const fuzzyTitleMatch = (videos, query) => {
  const q = normalizeKey(query);
  let best = null;
  let bestScore = 0;
  videos.forEach((v) => {
    const title = normalizeKey(v?.title || '');
    if (!title) return;
    if (title.includes(q)) {
      const score = q.length / title.length;
      if (score > bestScore) {
        best = v;
        bestScore = score;
      }
    }
  });
  return best;
};

export const executeChannelTool = async (toolName, args, context) => {
  const videos = context?.videos || [];
  if (!videos.length) {
    return { error: 'No channel JSON is loaded. Ask the user to upload or download channel data.' };
  }

  switch (toolName) {
    case 'plot_metric_vs_time': {
      const parsed = plotSchema.safeParse(args);
      if (!parsed.success) return { error: parsed.error.message };
      const field = resolveField(videos, parsed.data.metric);
      const data = videos
        .map((v) => ({
          date: v.release_date ? new Date(v.release_date).toISOString().slice(0, 10) : null,
          value: Number(v?.[field]),
          title: v.title || '',
          video_url: v.video_url || '',
        }))
        .filter((d) => d.date && !Number.isNaN(d.value))
        .sort((a, b) => new Date(a.date).valueOf() - new Date(b.date).valueOf());

      if (!data.length) {
        return { error: `No numeric data found for "${field}".` };
      }

      return {
        _chartType: 'metric_vs_time',
        metric: field,
        data,
      };
    }

    case 'compute_stats_json': {
      const parsed = statsSchema.safeParse(args);
      if (!parsed.success) return { error: parsed.error.message };
      const field = resolveField(videos, parsed.data.field);
      const vals = numericValues(videos, field);
      if (!vals.length) return { error: `No numeric values found for "${field}".` };
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sorted = [...vals].sort((a, b) => a - b);
      const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
      return {
        field,
        count: vals.length,
        mean: fmt(mean),
        median: fmt(median(sorted)),
        std: fmt(Math.sqrt(variance)),
        min: Math.min(...vals),
        max: Math.max(...vals),
      };
    }

    case 'play_video': {
      const parsed = playSchema.safeParse(args);
      if (!parsed.success) return { error: parsed.error.message };
      const query = parsed.data.query;
      const videosByDate = sortByReleaseDateDesc(videos);

      if (/most viewed/i.test(query)) {
        const top = videos.reduce((best, v) => {
          const views = Number(v?.view_count);
          if (Number.isNaN(views)) return best;
          if (!best || views > Number(best.view_count || 0)) return v;
          return best;
        }, null);
        if (top) {
          return {
            _cardType: 'video',
            title: top.title || 'Video',
            thumbnail_url: top.thumbnail_url || null,
            video_url: top.video_url || null,
          };
        }
      }

      const ordinal = pickOrdinal(query);
      if (ordinal) {
        const idx = Math.max(0, ordinal - 1);
        const selected = videosByDate[idx];
        if (selected) {
          return {
            _cardType: 'video',
            title: selected.title || `Video ${ordinal}`,
            thumbnail_url: selected.thumbnail_url || null,
            video_url: selected.video_url || null,
          };
        }
      }

      const match = fuzzyTitleMatch(videos, query);
      if (match) {
        return {
          _cardType: 'video',
          title: match.title || 'Video',
          thumbnail_url: match.thumbnail_url || null,
          video_url: match.video_url || null,
        };
      }

      return { error: 'No matching video found.' };
    }

    case 'generateImage': {
      const parsed = imageSchema.safeParse(args);
      if (!parsed.success) return { error: parsed.error.message };
      return { _imageRequest: true, prompt: parsed.data.prompt, anchor_image: parsed.data.anchor_image };
    }

    default:
      return { error: `Unknown tool: ${toolName}` };
  }
};

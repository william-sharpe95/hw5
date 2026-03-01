import { z } from 'zod';
import { CSV_TOOL_DECLARATIONS, executeTool as executeCsvTool } from './csvTools';
import { CHANNEL_TOOL_DECLARATIONS, CHANNEL_TOOL_SCHEMAS, executeChannelTool } from './channelTools';

export const TOOL_DECLARATIONS = [...CSV_TOOL_DECLARATIONS, ...CHANNEL_TOOL_DECLARATIONS];

const csvToolNames = new Set(CSV_TOOL_DECLARATIONS.map((t) => t.name));

const generateImageSchema = z.object({
  prompt: z.string().min(1),
  anchor_image: z.string().min(1),
});

export const executeTool = async (toolName, args, context) => {
  if (toolName === 'generateImage') {
    const parsed = generateImageSchema.safeParse(args);
    if (!parsed.success) return { error: parsed.error.message };
    const anchor =
      parsed.data.anchor_image === 'LAST_USER_IMAGE'
        ? context?.lastUserImage?.data || null
        : parsed.data.anchor_image;
    if (!anchor) return { error: 'No anchor image available.' };
    const normalizedAnchor = anchor.includes('base64,') ? anchor.split('base64,')[1] : anchor;

    const res = await fetch('/api/generate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: parsed.data.prompt, anchor_image: normalizedAnchor }),
    });
    const json = await res.json();
    if (!res.ok) return { error: json?.error || 'Image generation failed' };
    return {
      _imageType: 'generated',
      prompt: parsed.data.prompt,
      image_base64: json.image_base64,
      mime_type: json.mime_type || 'image/png',
    };
  }

  if (csvToolNames.has(toolName)) {
    return executeCsvTool(toolName, args, context?.csvRows || []);
  }

  if (CHANNEL_TOOL_SCHEMAS[toolName]) {
    return executeChannelTool(toolName, args, context?.channelData || {});
  }

  return { error: `Unknown tool: ${toolName}` };
};

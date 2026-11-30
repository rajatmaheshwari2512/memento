import data from '#lib/ai-edit/ai/ai-tools.json';

export type AiTool = {
  id: string;
  highlight: 'optional' | 'required' | 'ignored';
  pasteBack: boolean;
  ask: boolean;
  group: 'fix' | 'style';
  alone: boolean;
  instruction: string;
};

type ToolData = Omit<AiTool, 'pasteBack' | 'ask' | 'alone'> & { pasteBack?: boolean; ask?: boolean; alone?: boolean };

export const AI_TOOLS: AiTool[] = (data.tools as ToolData[]).map((tool) => ({
  ...tool,
  pasteBack: tool.pasteBack ?? true,
  ask: tool.ask ?? false,
  alone: tool.alone ?? false,
}));

export const MAX_SELECTED: number = data.maxSelected;

export const MAX_ASK_WORDS = 150;
export const MAX_WORDS = 500;

export const TOOL_GROUPS = [
  { group: 'fix', labelKey: 'editor_ai_fixes' },
  { group: 'style', labelKey: 'editor_ai_styles' },
] as const;

export const AREA = data.area as {
  markLongSide: number;
  markQuality: number;
  tint: [number, number, number, number];
  maskLongSide: number;
  feather: number;
  shapeTolerance: number;
  alignLongSide: number;
  maxMisalignment: number;
  photoLongSide: number;
  photoQuality: number;
};

type Shown = { width?: number | null; height?: number | null };

export const MAX_PHOTO = { megapixels: data.maxMegapixels, longSide: data.maxLongSide };

export const tooLargeForAi = ({ width, height }: Shown) =>
  !!width &&
  !!height &&
  (width * height > MAX_PHOTO.megapixels * 1_000_000 || Math.max(width, height) > MAX_PHOTO.longSide);

export const FULL_SIZE = { minShare: 0.9, aspectTolerance: 0.01 };

export function isFullSize(picture: { width: number; height: number }, { width, height }: Shown): boolean {
  if (!width || !height) {
    return true;
  }
  const side = (read: number, photo: number) => read >= photo * FULL_SIZE.minShare && read <= photo;
  const turned =
    (picture.width > picture.height && width < height) || (picture.width < picture.height && width > height);
  return (
    side(picture.width, width) &&
    side(picture.height, height) &&
    !turned &&
    Math.abs(picture.width / picture.height / (width / height) - 1) <= FULL_SIZE.aspectTolerance
  );
}

export const instructionFor = (tool: AiTool, words: string) =>
  tool.ask ? `${tool.instruction} ${words.trim()}` : tool.instruction;

export const has = (tools: AiTool[], tool: AiTool) => tools.some(({ id }) => id === tool.id);

const inOrder = (tools: AiTool[]) => AI_TOOLS.filter((tool) => has(tools, tool));

const keptWith = (selected: AiTool[], tool: AiTool) =>
  tool.alone ? [] : selected.filter((other) => !other.alone && !(tool.group === 'style' && other.group === 'style'));

export function toggleTool(selected: AiTool[], tool: AiTool): AiTool[] {
  if (has(selected, tool)) {
    return selected.filter(({ id }) => id !== tool.id);
  }
  const kept = keptWith(selected, tool);
  return kept.length < MAX_SELECTED ? inOrder([...kept, tool]) : selected;
}

export const changesWholePhoto = (selected: AiTool[]) => selected.some(({ highlight }) => highlight === 'ignored');

const fitsHighlight = (tool: AiTool, hasHighlight: boolean) =>
  (tool.highlight !== 'required' || hasHighlight) && (tool.highlight !== 'ignored' || !hasHighlight);

export function blockedReason(
  tool: AiTool,
  selected: AiTool[],
  hasHighlight: boolean,
): 'editor_ai_needs_highlight' | 'editor_ai_whole_only' | 'editor_ai_up_to' | null {
  if (has(selected, tool)) {
    return null;
  }
  if (!fitsHighlight(tool, hasHighlight)) {
    return tool.highlight === 'required' ? 'editor_ai_needs_highlight' : 'editor_ai_whole_only';
  }
  return keptWith(selected, tool).length >= MAX_SELECTED ? 'editor_ai_up_to' : null;
}

export const canGenerate = (selected: AiTool[], words: string, hasHighlight: boolean) =>
  (selected.length > 0 || words.trim() !== '') &&
  selected.every((tool) => fitsHighlight(tool, hasHighlight) && (!tool.ask || words.trim() !== ''));

export function combinedInstruction(tools: AiTool[], words: string): string {
  const text = words.trim();
  const picked = inOrder(tools);
  const items = picked.map((tool) => instructionFor(tool, text));
  if (text && picked.every(({ ask }) => !ask)) {
    items.push(text);
  }
  return items.length > 1
    ? [
        'Make all of these changes to the photo in one edit. Where an item says to keep something the same, that means apart from the other changes in this list:',
        ...items.map((item) => `- ${item}`),
      ].join('\n')
    : (items[0] ?? '');
}

export function combinedLabel(tools: AiTool[], words: string, nameOf: (tool: AiTool) => string): string {
  const text = words.trim();
  const picked = inOrder(tools);
  const parts = picked.map((tool) => (tool.ask ? `${nameOf(tool)}: ${text}` : nameOf(tool)));
  if (text && picked.every(({ ask }) => !ask)) {
    parts.push(text);
  }
  return parts.join(' + ');
}

export const toolLabelKey = (tool: AiTool) => `editor_ai_tool_${tool.id}`;
export const toolAskKey = (tool: AiTool) => `editor_ai_tool_${tool.id}_ask`;

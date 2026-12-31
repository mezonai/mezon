export type FoldableTool = 'agent' | 'fullscreen' | 'popout' | 'comment' | 'reactions' | 'raiseHand' | 'draw';

type ToolbarItem = FoldableTool | 'recording';

type ToolGroup = 'left' | 'center' | 'right';

const FOLD_ORDER: FoldableTool[] = ['agent', 'fullscreen', 'popout', 'comment', 'reactions', 'raiseHand', 'draw'];

const ITEMS: Record<ToolbarItem, { group: ToolGroup; width: number }> = {
	reactions: { group: 'left', width: 20 },
	comment: { group: 'left', width: 20 },
	recording: { group: 'left', width: 160 },
	agent: { group: 'center', width: 44 },
	raiseHand: { group: 'center', width: 44 },
	draw: { group: 'right', width: 36 },
	popout: { group: 'right', width: 36 },
	fullscreen: { group: 'right', width: 36 }
};

const ITEM_GAP: Record<ToolGroup, number> = { left: 12, center: 12, right: 4 };
const GROUP_GAP = 12;
const FIXED_BUTTON_WIDTH = 44;

const rowWidth = (widths: number[], gap: number) => widths.reduce((total, width) => total + width, 0) + gap * Math.max(0, widths.length - 1);

export const toolbarWidth = (fixedButtonCount: number, items: ToolbarItem[]) => {
	const widthsIn = (group: ToolGroup) => items.filter((item) => ITEMS[item].group === group).map((item) => ITEMS[item].width);
	const fixedButtons = Array.from({ length: fixedButtonCount }, () => FIXED_BUTTON_WIDTH);
	const sides = rowWidth(widthsIn('left'), ITEM_GAP.left) + rowWidth(widthsIn('right'), ITEM_GAP.right);
	const center = rowWidth([...fixedButtons, ...widthsIn('center')], ITEM_GAP.center);
	return center + (sides > 0 ? sides + 2 * GROUP_GAP : 0);
};

export const foldTools = (barWidth: number, fixedButtonCount: number, tools: FoldableTool[]): FoldableTool[] => {
	const folded: FoldableTool[] = [];
	for (const tool of FOLD_ORDER) {
		const visible = tools.filter((item) => !folded.includes(item));
		if (toolbarWidth(fixedButtonCount, visible) <= barWidth) break;
		if (visible.includes(tool)) folded.push(tool);
	}
	return folded;
};

export const recordingNeedsOwnRow = (barWidth: number, fixedButtonCount: number, tools: FoldableTool[]) =>
	toolbarWidth(fixedButtonCount, [...tools, 'recording']) > barWidth;

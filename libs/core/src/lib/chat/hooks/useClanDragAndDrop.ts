import type { ClanGroupItem } from '@mezon/store';
import { settingActions } from '@mezon/store';
import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';

export function useClanGroupDragAndDrop(items: ClanGroupItem[], setItems: (items: ClanGroupItem[]) => void, ids: string[]) {
	const dispatch = useDispatch();
	const [potentialDrag, setPotentialDrag] = useState<string | null>(null);
	const [startPoint, setStartPoint] = useState<{ x: number; y: number } | null>(null);
	const [draggedItem, setDraggedItem] = useState<string | null>(null);
	const [isDragging, setIsDragging] = useState(false);
	const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
	const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
	const [overItem, setOverItem] = useState<string | null>(null);
	const [dropZone, setDropZone] = useState<'top' | 'center' | 'bottom' | null>(null);
	const [groupIntent, setGroupIntent] = useState<{ targetId: string; draggedId: string } | null>(null);
	const [draggedFromGroup, setDraggedFromGroup] = useState<{ groupId: string; clanId: string } | null>(null);

	useEffect(() => {
		const onMove = (e: MouseEvent) => {
			if (!startPoint || !potentialDrag) return;
			const dx = Math.abs(e.clientX - startPoint.x);
			const dy = Math.abs(e.clientY - startPoint.y);
			if (!isDragging && (dx > 5 || dy > 5)) {
				setIsDragging(true);
				setDraggedItem(potentialDrag);

				if (!draggedFromGroup) {
					dispatch(settingActions.collapseAllGroups());
				}
			}
			if (isDragging) {
				setDragPosition({ x: e.clientX, y: e.clientY });
			}
		};

		const onUp = () => {
			if (isDragging && draggedItem && overItem && draggedItem !== overItem) {
				const reorderItems = (newItems: ClanGroupItem[]) => {
					setItems(newItems);
					dispatch(settingActions.reorderClanRailItems({ items: newItems, movedId: draggedFromGroup?.clanId || draggedItem }));
				};
				const draggedItemData = items.find((item) => item.id === draggedItem);
				const overItemData = items.find((item) => item.id === overItem);

				if (overItem.startsWith('gap-')) {
					const gapIndex = parseInt(overItem.replace('gap-', ''));

					if (draggedFromGroup) {
						dispatch(
							settingActions.removeClanFromGroup({
								groupId: draggedFromGroup.groupId,
								clanId: draggedFromGroup.clanId
							})
						);

						const newClanItem: ClanGroupItem = {
							type: 'clan',
							id: draggedFromGroup.clanId,
							clanId: draggedFromGroup.clanId
						};

						const existingIndex = items.findIndex((item) => item.id === newClanItem.id);
						const newItems = items.filter((item) => item.id !== newClanItem.id);
						newItems.splice(existingIndex >= 0 && existingIndex < gapIndex ? gapIndex - 1 : gapIndex, 0, newClanItem);
						reorderItems(newItems);
					} else {
						const oldIndex = items.findIndex((item) => item.id === draggedItem);
						if (oldIndex !== -1) {
							const newItems = [...items];
							const [movedItem] = newItems.splice(oldIndex, 1);

							const insertIndex = oldIndex < gapIndex ? gapIndex - 1 : gapIndex;
							newItems.splice(insertIndex, 0, movedItem);

							reorderItems(newItems);
						}
					}

					setPotentialDrag(null);
					setStartPoint(null);
					setDraggedItem(null);
					setIsDragging(false);
					setDragPosition(null);
					setOverItem(null);
					setDropZone(null);
					setGroupIntent(null);
					setDraggedFromGroup(null);
					return;
				}

				if (draggedFromGroup && !(dropZone === 'center' && overItemData?.groupId === draggedFromGroup.groupId)) {
					dispatch(
						settingActions.removeClanFromGroup({
							groupId: draggedFromGroup.groupId,
							clanId: draggedFromGroup.clanId
						})
					);

					if (dropZone === 'center') {
						if (overItemData?.type === 'clan' && overItemData.clanId) {
							dispatch(
								settingActions.createClanGroup({
									clanIds: [overItemData.clanId, draggedFromGroup.clanId]
								})
							);
						} else if (overItemData?.type === 'group' && overItemData.groupId) {
							dispatch(
								settingActions.addClanToGroup({
									groupId: overItemData.groupId,
									clanId: draggedFromGroup.clanId
								})
							);
						}
					} else if (dropZone === 'top' || dropZone === 'bottom') {
						const targetIndex = items.findIndex((item) => item.id === overItem);

						if (targetIndex !== -1) {
							const newClanItem: ClanGroupItem = {
								type: 'clan',
								id: draggedFromGroup.clanId,
								clanId: draggedFromGroup.clanId
							};

							const newItems = items.filter((item) => item.id !== newClanItem.id);
							const updatedTargetIndex = newItems.findIndex((item) => item.id === overItem);
							const insertIndex = dropZone === 'top' ? updatedTargetIndex : updatedTargetIndex + 1;
							newItems.splice(insertIndex, 0, newClanItem);
							reorderItems(newItems);
						}
					} else {
						dispatch(settingActions.initializeClanGroupOrder(ids));
					}
				} else if (!draggedFromGroup) {
					let isGroupingIntent = false;

					if (dropZone === 'center' && draggedItemData?.type === 'clan' && overItemData?.type === 'group') {
						isGroupingIntent = true;
					} else if (dropZone === 'center' && draggedItemData?.type === 'clan' && overItemData?.type === 'clan') {
						isGroupingIntent = true;
					}

					if (isGroupingIntent) {
						if (draggedItemData?.type === 'clan' && overItemData?.type === 'clan' && draggedItemData.clanId && overItemData.clanId) {
							dispatch(
								settingActions.createClanGroup({
									clanIds: [overItemData.clanId, draggedItemData.clanId]
								})
							);
						} else if (
							draggedItemData?.type === 'clan' &&
							overItemData?.type === 'group' &&
							draggedItemData.clanId &&
							overItemData.groupId
						) {
							dispatch(
								settingActions.addClanToGroup({
									groupId: overItemData.groupId,
									clanId: draggedItemData.clanId
								})
							);
						}
					} else if (dropZone === 'top' || dropZone === 'bottom') {
						const oldIndex = items.findIndex((item) => item.id === draggedItem);
						const newIndex = items.findIndex((item) => item.id === overItem);

						if (oldIndex !== -1 && newIndex !== -1) {
							const newItems = [...items];
							const [movedItem] = newItems.splice(oldIndex, 1);

							const targetIndex = newItems.findIndex((item) => item.id === overItem);
							const insertIndex = dropZone === 'top' ? targetIndex : targetIndex + 1;
							newItems.splice(insertIndex, 0, movedItem);
							reorderItems(newItems);
						}
					}
				}
			}

			setPotentialDrag(null);
			setStartPoint(null);
			setDraggedItem(null);
			setIsDragging(false);
			setDragPosition(null);
			setOverItem(null);
			setDropZone(null);
			setGroupIntent(null);
			setDraggedFromGroup(null);
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);

		return () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
		};
	}, [startPoint, potentialDrag, isDragging, draggedItem, overItem, dropZone, items, dispatch, setItems, draggedFromGroup, ids]);

	const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>, id: string, fromGroup?: { groupId: string; clanId: string }) => {
		if (e.button !== 0) return;
		e.stopPropagation();
		setStartPoint({ x: e.clientX, y: e.clientY });
		setPotentialDrag(id);

		let offsetX;

		if (fromGroup) {
			offsetX = 20;
		} else {
			const rect = e.currentTarget.getBoundingClientRect();
			offsetX = e.clientX - rect.left;
		}

		setDragOffset({ x: offsetX, y: 10 });

		if (fromGroup) {
			setDraggedFromGroup(fromGroup);
		}
	};

	const handleMouseEnter = (id: string, mouseY: number, elementRect: DOMRect) => {
		if (isDragging && draggedItem !== id) {
			setOverItem(id);

			if (id.startsWith('gap-')) {
				setDropZone(null);
				setGroupIntent(null);
				return;
			}

			const elementHeight = elementRect.height;
			const relativeY = mouseY - elementRect.top;

			const topZone = elementHeight * 0.4;
			const bottomZone = elementHeight * 0.6;

			let zone: 'top' | 'center' | 'bottom';
			if (relativeY < topZone) {
				zone = 'top';
			} else if (relativeY > bottomZone) {
				zone = 'bottom';
			} else {
				zone = 'center';
			}

			setDropZone(zone);

			const draggedItemData = items.find((item) => item.id === draggedItem);
			const overItemData = items.find((item) => item.id === id);

			const shouldShowGroupIntent =
				(draggedItemData?.type === 'clan' && overItemData?.type === 'group' && zone === 'center') ||
				(draggedItemData?.type === 'clan' &&
					overItemData?.type === 'clan' &&
					zone === 'center' &&
					relativeY > elementHeight * 0.45 &&
					relativeY < elementHeight * 0.55) ||
				(draggedFromGroup && overItemData?.type === 'group' && zone === 'center') ||
				(draggedFromGroup &&
					overItemData?.type === 'clan' &&
					zone === 'center' &&
					relativeY > elementHeight * 0.45 &&
					relativeY < elementHeight * 0.55);

			if (draggedItem && shouldShowGroupIntent) {
				setGroupIntent({ targetId: id, draggedId: draggedItem });
			} else {
				setGroupIntent(null);
			}
		}
	};

	return {
		draggingState: {
			isDragging,
			draggedItem,
			dragPosition,
			dragOffset,
			overItem,
			dropZone,
			groupIntent,
			draggedFromGroup
		},
		handleMouseDown,
		handleMouseEnter
	};
}

export function useExpandedGroupDragAndDrop(groupId: string, clanIds: string[]) {
	const dispatch = useDispatch();
	const [potentialDrag, setPotentialDrag] = useState<string | null>(null);
	const [startPoint, setStartPoint] = useState<{ x: number; y: number } | null>(null);
	const [draggedItem, setDraggedItem] = useState<string | null>(null);
	const [isDragging, setIsDragging] = useState(false);
	const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
	const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
	const [overItem, setOverItem] = useState<string | null>(null);
	const [dropZone, setDropZone] = useState<'top' | 'bottom' | null>(null);

	useEffect(() => {
		const onMove = (e: MouseEvent) => {
			if (!startPoint || !potentialDrag) return;
			const dx = Math.abs(e.clientX - startPoint.x);
			const dy = Math.abs(e.clientY - startPoint.y);
			if (!isDragging && (dx > 5 || dy > 5)) {
				setIsDragging(true);
				setDraggedItem(potentialDrag);
			}
			if (isDragging) {
				setDragPosition({ x: e.clientX, y: e.clientY });
			}
		};

		const onUp = () => {
			if (isDragging && draggedItem && overItem && draggedItem !== overItem) {
				const oldIndex = clanIds.indexOf(draggedItem);
				const newIndex = clanIds.indexOf(overItem);

				if (oldIndex !== -1 && newIndex !== -1) {
					const newClanIds = [...clanIds];
					const [movedClan] = newClanIds.splice(oldIndex, 1);

					const targetIndex = newClanIds.indexOf(overItem);
					const insertIndex = dropZone === 'top' ? targetIndex : targetIndex + 1;
					newClanIds.splice(insertIndex, 0, movedClan);

					dispatch(
						settingActions.reorderClansInGroup({
							groupId,
							clanIds: newClanIds
						})
					);
				}
			}

			setPotentialDrag(null);
			setStartPoint(null);
			setDraggedItem(null);
			setIsDragging(false);
			setDragPosition(null);
			setOverItem(null);
			setDropZone(null);
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('mouseup', onUp);

		return () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('mouseup', onUp);
		};
	}, [startPoint, potentialDrag, isDragging, draggedItem, overItem, dropZone, clanIds, groupId, dispatch]);

	const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>, clanId: string) => {
		if (e.button !== 0) return;
		setStartPoint({ x: e.clientX, y: e.clientY });
		setPotentialDrag(clanId);
		setDragOffset({
			x: 20,
			y: 10
		});
	};

	const handleMouseEnter = (clanId: string, mouseY: number, elementRect: DOMRect) => {
		if (isDragging && draggedItem !== clanId) {
			setOverItem(clanId);

			// Calculate drop zone for reordering
			const elementHeight = elementRect.height;
			const relativeY = mouseY - elementRect.top;
			const midPoint = elementHeight / 2;

			const zone = relativeY < midPoint ? 'top' : 'bottom';
			setDropZone(zone);
		}
	};

	return {
		draggingState: {
			isDragging,
			draggedItem,
			dragPosition,
			dragOffset,
			overItem,
			dropZone
		},
		handleMouseDown,
		handleMouseEnter
	};
}

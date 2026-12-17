export function resolveLastSeenEventTimestamp(event: { message_id?: string; timestamp_seconds?: number }): number | undefined {
	const { message_id, timestamp_seconds } = event;
	const isExplicitZeroMsg = message_id === '0' || message_id === '';
	return typeof timestamp_seconds === 'number' && (timestamp_seconds > 0 || isExplicitZeroMsg) ? timestamp_seconds : undefined;
}

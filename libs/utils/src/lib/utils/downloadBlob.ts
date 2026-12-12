/** Keep the URL alive while Safari/Firefox start consuming the download. */
export function downloadBlob(blob: Blob, filename: string): void {
	const link = document.createElement('a');
	const url = URL.createObjectURL(blob);
	try {
		link.href = url;
		link.download = filename;
		document.body.appendChild(link);
		link.click();
	} finally {
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 60_000);
	}
}

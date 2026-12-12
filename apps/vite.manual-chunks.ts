/** Keep Chat and Discover's production chunk boundaries consistent. */
export function manualChunks(id: string): string | undefined {
	const normalizedId = id.replace(/\\/g, '/');
	const language = normalizedId.match(/\/libs\/translations\/src\/languages\/([^/]+)\//)?.[1];
	if (language) return `i18n-${language}`;

	const modulePath = normalizedId.split('/node_modules/').pop();
	if (!modulePath || modulePath === normalizedId) return undefined;
	const parts = modulePath.split('/');
	const packageName = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0];

	if (packageName.startsWith('@tiptap/')) return 'vendor-tiptap';
	if (packageName === 'react-datepicker') return 'vendor-datepicker';
	if (packageName === 'react-pdf' || packageName === 'pdfjs-dist') return 'vendor-pdf';
	if (['react-router', 'react-router-dom', '@remix-run/router'].includes(packageName)) return 'vendor-router';
	if (['@reduxjs/toolkit', 'redux', 'react-redux', 'redux-thunk', 'redux-persist', 'reselect'].includes(packageName)) return 'vendor-redux';
	if (['react', 'react-dom', 'scheduler'].includes(packageName)) return 'vendor-react';
	if (packageName === 'mezon-js-protobuf') return 'vendor-protobuf';
	if (packageName === 'mezon-js') return 'vendor-mezon';
	return undefined;
}
